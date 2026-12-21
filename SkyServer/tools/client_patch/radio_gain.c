// Built for arm64-v8a only. No FMOD pointers cross threads or survive scene changes.
#define _GNU_SOURCE
#include <jni.h>
#include <link.h>
#include <string.h>
#include <stdint.h>

static uint32_t *duck;

static int locate(struct dl_phdr_info *info, size_t size, void *unused) {
    const char *name = info->dlpi_name;
    if (!name) return 0;
    const char *slash = strrchr(name, '/');
    if (strcmp(slash ? slash + 1 : name, "libBootloader.so")) return 0;
    for (int i = 0; i < info->dlpi_phnum; ++i) {
        const ElfW(Phdr) *p = &info->dlpi_phdr[i];
        if (p->p_type == PT_LOAD && p->p_flags == (PF_R | PF_W) &&
            p->p_vaddr + p->p_memsz == 0x384aa54) {
            duck = (uint32_t *)(info->dlpi_addr + 0x384aa50);
            return 1;
        }
    }
    return 0;
}

// Main thread only. The original audio loop reads one aligned float per update.
JNIEXPORT jboolean JNICALL Java_com_tgc_sky_ui_Radio_duck(JNIEnv *env, jclass type, jfloat value) {
    if (!duck) dl_iterate_phdr(locate, NULL);
    if (!duck || !(value >= 0 && value <= 1)) return JNI_FALSE;
    uint32_t bits;
    memcpy(&bits, &value, sizeof(bits));
    __atomic_store_n(duck, bits, __ATOMIC_RELAXED);
    return JNI_TRUE;
}
