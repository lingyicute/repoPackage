#!/usr/bin/env python3
"""Compile the run-3 picker and radio, then splice their calls into classes3.dex."""
import argparse
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
CATALOG = HERE.parents[1] / 'docs/MAPS.md'
PACKAGE = 'com/tgc/sky'
ACTIVITY = 'Lcom/tgc/sky/GameActivity;'
COMPLETE = 'onKeyboardCompleteNative(Ljava/lang/String;ZZ)V'
CALL = f'invoke-virtual {{v1, v0, v2, v2}}, {ACTIVITY}->{COMPLETE}'
HOOK = f'invoke-static {{v1, v0, v2}}, Lcom/tgc/sky/ui/TeleportPicker;->submit({ACTIVITY}Ljava/lang/String;Z)V'


def catalog(path=CATALOG):
    rows = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        if not line.startswith('|') or '`' not in line:
            continue
        label, name, entries = (cell.strip() for cell in line.strip('|').split('|'))
        fields = [name, *entries.split('、')]
        if not label or any(not re.fullmatch(r'`[A-Za-z0-9_]{1,63}`', f) for f in fields):
            raise ValueError(f'invalid map row: {line}')
        name, *points = [f[1:-1] for f in fields]
        if name in rows or points[0] != '0' or len(set(points)) != len(points):
            raise ValueError(f'duplicate map/entry or missing default: {name}')
        rows[name] = (label, points)
    if not rows:
        raise ValueError('empty map catalog')
    return rows


def inject(text):
    start = text.index('.method private submitText(Landroid/widget/TextView;)V')
    end = text.index('.end method', start)
    method = text[start:end]
    if method.count(CALL) != 1 or '->m_isCallbackTextfield:Z' not in method or HOOK in text:
        raise ValueError('unexpected run-3 TextField.submitText')
    return text[:start] + method.replace(CALL, HOOK) + text[end:]


RADIO = 'Lcom/tgc/sky/ui/Radio;'


def inject_radio(activity, oauth):
    for event in ('Resume', 'Pause'):
        method = f'on{event}()V'
        start = activity.index(f'.method protected {method}')
        end = activity.index('.end method', start)
        block = activity[start:end]
        call = f'invoke-super {{p0}}, Lcom/tgc/sky/TGCNativeActivity;->{method}'
        hook = f'invoke-static {{p0}}, {RADIO}->{event.lower()}(Landroid/app/Activity;)V'
        if block.count(call) != 1 or hook in block:
            raise ValueError(f'unexpected run-3 {method}')
        pair = [call, hook] if event == 'Resume' else [hook, call]
        if event == 'Resume':
            pair.insert(0, 'invoke-static {}, Lcom/tgc/sky/ui/RoomHttp;->start()V')
        activity = activity[:start] + block.replace(call, '\n    '.join(pair)) + activity[end:]
    # OAuth$4.<init> receives error, accountId, idToken, alias in that order.
    signature = '.method private OnAccountSuccess(' + 'Ljava/lang/String;' * 4 + ')V'
    start = oauth.index(signature)
    end = oauth.index('.end method', start)
    block = oauth[start:end]
    anchor = 'iget-object v0, p0, Lcom/tgc/sky/accounts/OAuth;->m_activity:Lcom/tgc/sky/GameActivity;'
    hook = f'invoke-static {{p3}}, {RADIO}->login(Ljava/lang/String;)V'
    if block.count(anchor) != 1 or hook in block or 'Lcom/tgc/sky/accounts/OAuth$4;-><init>' not in block:
        raise ValueError('unexpected run-3 OAuth.OnAccountSuccess')
    oauth = oauth[:start] + block.replace(anchor, hook + '\n    ' + anchor) + oauth[end:]
    return activity, oauth


def payload_files(decoded):
    ui = decoded / PACKAGE / 'ui'
    annotations = decoded / 'com/android/tools/r8/annotations'
    files = []
    for f in decoded.rglob('*.smali'):
        # D8 can emit compiler metadata (e.g. LambdaMethod) alongside lambda
        # implementations. Keep the implementations, not the annotation library.
        if f.parent == annotations:
            continue
        if f.parent != ui or not f.name.startswith(('ChatCommands', 'NetHealth', 'Teleport', 'Radio', 'RoomHttp')):
            raise ValueError(f'unexpected D8 output: {f}')
        files.append(f)
    required = {'ChatCommands.smali', 'NetHealth.smali', 'TeleportPicker.smali', 'TeleportMaps.smali',
                'Radio.smali', 'RadioIO.smali', 'RadioLyrics.smali', 'RoomHttp.smali'}
    if not required <= {f.name for f in files}:
        raise ValueError('missing picker or radio classes')
    return files


def room_stubs(work):
    # Compile-only signatures from run-3 classes3.dex. Only com/tgc/sky/ui
    # is passed to D8: never duplicate the APK's OkHttp or Okio classes.
    sources = {
        'okio.ByteString': """class ByteString {
            public static native ByteString of(byte[] bytes);
            public native int size();
            public native byte[] toByteArray();
        }""",
        'okhttp3.Response': 'class Response {}',
        'okhttp3.Request': """class Request {
            public static class Builder {
                public native Builder url(String url);
                public native Request build();
            }
        }""",
        'okhttp3.WebSocket': """interface WebSocket {
            long queueSize();
            boolean send(okio.ByteString bytes);
            boolean send(String text);
            void cancel();
        }""",
        'okhttp3.WebSocketListener': """abstract class WebSocketListener {
            public void onOpen(WebSocket ws, Response response) {}
            public abstract void onMessage(WebSocket ws, okio.ByteString bytes);
            public abstract void onMessage(WebSocket ws, String text);
            public abstract void onFailure(WebSocket ws, Throwable error, Response response);
            public abstract void onClosing(WebSocket ws, int code, String reason);
            public abstract void onClosed(WebSocket ws, int code, String reason);
        }""",
        'okhttp3.OkHttpClient': """class OkHttpClient {
            public native WebSocket newWebSocket(Request request, WebSocketListener listener);
            public static class Builder {
                public native Builder followRedirects(boolean enabled);
                public native Builder followSslRedirects(boolean enabled);
                public native Builder retryOnConnectionFailure(boolean enabled);
                public native Builder connectTimeout(long n, java.util.concurrent.TimeUnit unit);
                public native Builder readTimeout(long n, java.util.concurrent.TimeUnit unit);
                public native Builder pingInterval(long n, java.util.concurrent.TimeUnit unit);
                public native OkHttpClient build();
            }
        }""",
    }
    for name, body in sources.items():
        package, cls = name.split('.')
        path = work / (cls + '.java')
        path.write_text(f'package {package}; public {body}')
        yield path


def build(root, android, d8, baksmali):
    sky = root / PACKAGE
    target = sky / 'ui/TextField.smali'
    patched = inject(target.read_text(encoding='utf-8'))
    if f'.method public native {COMPLETE}' not in (sky / 'GameActivity.smali').read_text():
        raise ValueError('missing GameActivity callback')
    activity = sky / 'GameActivity.smali'
    oauth = sky / 'accounts/OAuth.smali'
    new_activity, new_oauth = inject_radio(activity.read_text(), oauth.read_text())
    rows = catalog()
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        # Compile-time stub only. Never include the activity itself in D8 inputs.
        stub = work / 'GameActivity.java'
        stub.write_text('package com.tgc.sky; public class GameActivity extends android.app.Activity {\n'
                        ' public native void onKeyboardCompleteNative(String text, boolean callback, boolean close);\n}')
        config = work / 'BuildConfig.java'
        config.write_text('package com.tgc.sky; public class BuildConfig { public static String SKY_SERVER_HOSTNAME; }')
        data = work / 'TeleportMaps.java'
        lines = [json.dumps('\t'.join([label, name, *points]), ensure_ascii=False)
                 for name, (label, points) in rows.items()]
        data.write_text('package com.tgc.sky.ui; final class TeleportMaps { static final String[] ROWS = {\n'
                        + ',\n'.join(lines) + '\n}; }', encoding='utf-8')
        subprocess.run(['javac', '--release', '8', '-encoding', 'UTF-8', '-classpath', android,
                        '-d', work, stub, config, data, *room_stubs(work), HERE / 'ChatCommands.java', HERE / 'NetHealth.java', HERE / 'TeleportPicker.java', HERE / 'RoomHttp.java',
                        *sorted(HERE.glob('Radio*.java'))], check=True)
        classes = sorted((work / PACKAGE / 'ui').glob('*.class'))
        subprocess.run([d8, '--min-api', '26', '--lib', android, '--output', work, *classes], check=True)
        decoded = work / 'decoded'
        subprocess.run(['java', '-jar', baksmali, 'disassemble', work / 'classes.dex', '-o', decoded], check=True)
        for f in payload_files(decoded):
            with (sky / 'ui' / f.name).open('xb') as out:
                out.write(f.read_bytes())
    activity.write_text(new_activity, encoding='utf-8')
    oauth.write_text(new_oauth, encoding='utf-8')
    target.write_text(patched, encoding='utf-8')
    print(f'Teleport picker: {len(rows)} maps, {sum(len(p) for _, p in rows.values())} entrances')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('smali', 'android_jar', 'd8', 'baksmali_jar'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    build(args.smali, args.android_jar, args.d8, args.baksmali_jar)
