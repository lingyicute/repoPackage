// run-3 arm64: replace game transport only. Single-threaded, one peer per host.
// Linked against libBootloader's existing PLT, no loader or writable code needed.
#include <stddef.h>
#include <stdint.h>

// Android arm64 Bionic ABI. Build freestanding so no runtime is linked in.
struct timespec { long tv_sec, tv_nsec; };
struct pollfd { int fd; short events, revents; };
extern int clock_gettime(int, struct timespec *);
extern int poll(struct pollfd *, unsigned, int);
extern int socket(int, int, int), connect(int, const void *, unsigned), close(int);
extern int getsockopt(int, int, int, void *, unsigned *);
extern long send(int, const void *, size_t, int), recv(int, void *, size_t, int);
extern void *calloc(size_t, size_t), free(void *);
extern void *memcpy(void *, const void *, size_t), *memmove(void *, const void *, size_t);
extern int *__errno(void);
#define errno (*__errno())
enum { EINTR = 4, EAGAIN = 11, EINPROGRESS = 115, POLLOUT = 4,
       SOCK_STREAM = 1, SOCK_NONBLOCK = 2048, SOCK_CLOEXEC = 0x80000,
       MSG_NOSIGNAL = 0x4000, SOL_SOCKET = 1, SO_ERROR = 4, SO_PEERCRED = 17, CLOCK_MONOTONIC = 1 };

typedef struct { uint16_t family, port; uint8_t ip[24]; } Address;
typedef struct { uint64_t reserved[2]; uint8_t *bytes; size_t size; } Packet;
extern Packet *packet_create(const void *, size_t, unsigned);
extern void packet_destroy(Packet *);

typedef struct Host Host;
typedef struct {
    Host *owner;
    uint8_t pad[0x24 - sizeof(Host *)];
    Address address;
    uint8_t pad2[8];
    uint32_t state;
    uint8_t pad3[0x7c - 0x4c];
    uint32_t lastReceive;
    uint8_t reserved[0x1d8 - 0x80];
} Peer;
typedef struct {
    int type;
    Peer *peer;
    unsigned channel, reason;
    Packet *packet;
} Event;
_Static_assert(offsetof(Event, packet) == 24 && offsetof(Event, reason) == 20, "event ABI");
_Static_assert(offsetof(Peer, address) == 0x24 && sizeof(Peer) == 0x1d8, "peer ABI");

enum { MAX_RECORD = 0x2120 };
enum { FAILED, CONNECTING, OPEN };
struct Host {
    // The unmodified stats callback at 0x1add2dc walks these fields even
    // before CONNECT. Leave space for callbacks at +0x2b10 and +0x2b18.
    uint8_t pad[0x38];
    Peer *peers;
    size_t peerCount;
    uint8_t pad2[8];
    uint32_t serviceTime;
    uint8_t pad3[0x2b20 - 0x54];
    size_t connectedPeers;
    uint8_t pad4[0x2c00 - 0x2b28];
    Peer peer;
    // Private adapter storage, outside the native stats ABI. At most seven
    // other players are present; coalesce repeated resets until the next ACK.
    uint8_t resets[7], reset_count;
    int fd, state;
    uint32_t last;
    size_t used, start, end;
    uint8_t rx[MAX_RECORD + 2], tx[256 * 1024];
};

_Static_assert(offsetof(Host, peers) == 0x38 && offsetof(Host, peerCount) == 0x40 &&
               offsetof(Host, serviceTime) == 0x50 && offsetof(Host, connectedPeers) == 0x2b20 &&
               offsetof(Host, peer) == 0x2c00, "host stats ABI");
_Static_assert(offsetof(Peer, state) == 0x48 && offsetof(Peer, lastReceive) == 0x7c, "peer stats ABI");

static void set_state(Host *h, int state) {
    h->state = state;
    h->connectedPeers = state == OPEN;
    h->peer.state = state == OPEN ? 5 : state == CONNECTING ? 1 : 0;
}

static uint32_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000);
}

Host *room_create(void) {
    Host *h = calloc(1, sizeof(Host));
    if (h) {
        h->fd = -1;
        h->peer.owner = h;
        h->peers = &h->peer;
        h->peerCount = 1;
    }
    return h;
}

void room_destroy(Host *h) {
    if (!h) return;
    if (h->fd >= 0) close(h->fd);
    free(h);
}

// Linux arm64 getpid. No extra imports in the run-3 PLT. The abstract
// socket name is public; both ends check the kernel-provided peer PID.
static unsigned process_id(void) {
    register long nr __asm__("x8") = 172;
    register long result __asm__("x0");
    __asm__ volatile("svc #0" : "=r"(result) : "r"(nr) : "memory", "cc");
    return (unsigned)result;
}

Peer *room_connect(Host *h, const Address *address) {
    h->peer.address.family = address->family;
    h->peer.address.port = address->port;
    memcpy(h->peer.address.ip, address->ip, address->family == 2 ? 4 : 24);
    h->last = now_ms();
    set_state(h, FAILED);
    // sockaddr_un: AF_UNIX, abstract namespace, 'r' + ten decimal digits.
    struct { uint16_t family; char zero, prefix, digits[10]; } target;
    target.family = 1;
    target.zero = 0;
    target.prefix = 'r';
    unsigned pid = process_id();
    for (int i = 9; i >= 0; --i, pid /= 10) target.digits[i] = '0' + pid % 10;
    h->fd = socket(1, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (h->fd < 0) return &h->peer;
    if (connect(h->fd, &target, sizeof(target)) == 0 || errno == EINPROGRESS)
        set_state(h, CONNECTING);
    return &h->peer;
}

void room_disconnect(Peer *p) {
    if (p) set_state(p->owner, FAILED);
}

static int retry(void) {
    int e = errno;
    return e == EAGAIN || e == EINTR;
}

void room_flush(Host *h) {
    if (h->state != OPEN || h->end == h->start) return;
    long n = send(h->fd, h->tx + h->start, h->end - h->start, MSG_NOSIGNAL);
    if (n < 0 && retry()) return;
    if (n <= 0) { set_state(h, FAILED); return; }
    h->start += n;
    if (h->start == h->end) h->start = h->end = 0;
}

static void enqueue(Host *h, const uint8_t *bytes, size_t size) {
    if (h->state != OPEN || size > MAX_RECORD || size + 2 > sizeof(h->tx) - (h->end - h->start)) {
        set_state(h, FAILED);
        return;
    }
    if (h->end + size + 2 > sizeof(h->tx)) {
        h->end -= h->start;
        memmove(h->tx, h->tx + h->start, h->end);
        h->start = 0;
    }
    h->tx[h->end++] = (uint8_t)size;
    h->tx[h->end++] = (uint8_t)(size >> 8);
    if (size) memcpy(h->tx + h->end, bytes, size);
    h->end += size;
    room_flush(h);
}

// Called only on the remote branch at 0x11f4b88 with a resolved player.
// Follow the same active connection used for LevelUpdate, never pending.
// Do not send from the middle of Avatar initialization or retain game pointers.
void room_avatar_reset(const uint8_t *player, const uint8_t *world) {
    const uint8_t *net = *(const uint8_t *const *)(world + 456);
    const uint8_t *manager = net ? *(const uint8_t *const *)(net + 40) : NULL;
    const uint8_t *conn = manager ? *(const uint8_t *const *)(manager + 16) : NULL;
    Host *h = conn ? *(Host *const *)(conn + 24) : NULL;
    uint8_t id = player[4];
    if (!h || h->state != OPEN || !id || h->reset_count >= sizeof(h->resets)) return;
    for (unsigned i = 0; i < h->reset_count; ++i)
        if (h->resets[i] == id) return;
    h->resets[h->reset_count++] = id;
}

int room_send(Peer *p, unsigned channel, Packet *packet) {
    (void)channel; // Both channels now use the same ordered stream.
    if (p && packet) {
        Host *h = p->owner;
        const uint8_t *b = packet->bytes;
        // Original run-3 ACK: 6 outer bytes, 3 GameMsg bytes, 2 sequences.
        // Only the private upstream WSS record gets the optional netId suffix.
        if (h->reset_count && packet->size == 11 && b[4] == 14 && b[6] == 14 && b[7]) {
            uint8_t ack[11 + sizeof(h->resets)];
            memcpy(ack, b, 11);
            memcpy(ack + 11, h->resets, h->reset_count);
            enqueue(h, ack, 11 + h->reset_count);
            h->reset_count = 0;
        } else enqueue(h, b, packet->size);
    } else room_disconnect(p);
    packet_destroy(packet);
    return p && p->owner->state == OPEN ? 0 : -1;
}

static unsigned le16(const uint8_t *b) { return b[0] | ((unsigned)b[1] << 8); }

int room_service(Host *h, Event *e) {
    *e = (Event){ .peer = &h->peer };
    uint32_t now = now_ms();
    h->serviceTime = now;
    h->peer.lastReceive = h->last;
    if (h->state == FAILED || now - h->last > 18000) goto lost;
    if (h->state == CONNECTING) {
        struct pollfd f = { h->fd, POLLOUT, 0 };
        int r = poll(&f, 1, 0), error = 0;
        unsigned len = sizeof(error);
        if (!r || (r < 0 && retry())) return 0;
        if (r < 0 || !(f.revents & POLLOUT) || getsockopt(h->fd, SOL_SOCKET, SO_ERROR, &error, &len) || error) goto lost;
        unsigned cred[3];
        len = sizeof(cred);
        if (getsockopt(h->fd, SOL_SOCKET, SO_PEERCRED, cred, &len) ||
            len != sizeof(cred) || cred[0] != process_id()) goto lost;
        set_state(h, OPEN);
        h->peer.lastReceive = h->last = now;
        e->type = 1;
        return 1;
    }
    room_flush(h);
    if (h->state != OPEN) goto lost;
    // Read exactly one record. A partial header/body stays in this host until next poll.
    for (;;) {
        size_t need = 2;
        if (h->used >= 2) {
            unsigned size = le16(h->rx);
            if (!size) {
                h->used = 0;
                h->peer.lastReceive = h->last = now;
                return 0;
            }
            if (size < 3 || size > 0x2103) goto lost;
            need += size;
            if (h->used == need) {
                // Exactly one server frame, never accept a second Connect.
                if (!h->rx[2] || le16(h->rx + 3) != size - 3) goto lost;
                e->packet = packet_create(h->rx + 2, size, 0);
                if (!e->packet) goto lost;
                h->used = 0;
                h->peer.lastReceive = h->last = now;
                e->type = 3;
                return 1;
            }
        }
        long n = recv(h->fd, h->rx + h->used, need - h->used, 0);
        if (n < 0 && retry()) return 0;
        if (n <= 0) goto lost;
        h->used += n;
    }
lost:
    set_state(h, FAILED);
    e->type = 2;
    return 1;
}
