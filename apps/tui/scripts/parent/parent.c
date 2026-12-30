/*
 * What is installed as the command: starts the real program, .NAME/NAME next to it, waits, and puts the terminal back when
 * that was killed or crashed, which it cannot do itself. Without a libc, so that it is a few kB, has no licence of others in
 * it and is built for every processor on one machine: `build` next to this file.
 *
 * What the program writes to stderr while it draws would be lost with its screen, so it is held back and said at the end.
 */
/* NAME and VARIABLES come from src/name.ts, through `build`. */
#define SIGNAL_COUNT 64
#define HELD 32768

typedef unsigned long word;
typedef struct { unsigned iflag, oflag, cflag, lflag; unsigned char line, cc[19]; } Keyboard;
typedef struct { void (*handler)(int, int *, void *); word flags; void (*restorer)(void); word mask; } Action;
typedef struct { int fd; short events, revents; } Poll;

enum { INT = 2, QUIT = 3, KILL = 9, TERM = 15, HUP = 1, USR1 = 10, PIPE = 13, CHLD = 17, CONT = 18, STOP = 19, TSTP = 20, TTIN = 21, TTOU = 22 };
#define SETMASK 2
#define GET_KEYBOARD 0x5401
#define SET_KEYBOARD 0x5402
#define DROP_INPUT 0x540B
#define CANONICAL 2
#define UNTRACED 2
#define NONBLOCKING 04000
#define CLOSE_ON_EXEC 02000000
#define DIES_WITH_PARENT 1

#if defined(__x86_64__)
enum { READ = 0, WRITE = 1, CLOSE = 3, ACTION = 13, MASK = 14, IOCTL = 16, GETPID = 39, CLONE = 56, EXECVE = 59, WAIT = 61, SEND = 62, FCNTL = 72, PRCTL = 157, EXIT = 231, READLINKAT = 267, PPOLL = 271, DUP3 = 292, PIPE2 = 293 };
static long call(long n, long a, long b, long c, long d, long e) {
  long result;
  register long r10 __asm__("r10") = d;
  register long r8 __asm__("r8") = e;
  __asm__ volatile("syscall" : "=a"(result) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10), "r"(r8) : "rcx", "r11", "memory");
  return result;
}
__asm__(".globl _start\n_start: xor %ebp,%ebp\nmov %rsp,%rdi\nand $-16,%rsp\ncall begin\n"
        ".globl back\nback: mov $15,%eax\nsyscall\n");
#define RESTORER 0x04000000
#elif defined(__aarch64__)
enum { READ = 63, WRITE = 64, CLOSE = 57, ACTION = 134, MASK = 135, IOCTL = 29, GETPID = 172, CLONE = 220, EXECVE = 221, WAIT = 260, SEND = 129, FCNTL = 25, PRCTL = 167, EXIT = 94, READLINKAT = 78, PPOLL = 73, DUP3 = 24, PIPE2 = 59 };
static long call(long n, long a, long b, long c, long d, long e) {
  register long x8 __asm__("x8") = n;
  register long x0 __asm__("x0") = a;
  register long x1 __asm__("x1") = b;
  register long x2 __asm__("x2") = c;
  register long x3 __asm__("x3") = d;
  register long x4 __asm__("x4") = e;
  __asm__ volatile("svc 0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4) : "memory", "cc");
  return x0;
}
__asm__(".globl _start\n_start: mov x29,#0\nmov x0,sp\nbl begin\n"
        ".globl back\nback: mov x8,#139\nsvc 0\n");
#define RESTORER 0x04000000
#else
#error "no system calls for this processor"
#endif
extern void back(void);

static int length(const char *text) { int n = 0; while (text[n]) n++; return n; }
static int same(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return *a == *b; }
static void write_all(int fd, const char *from, long size) {
  while (size > 0) {
    long done = call(WRITE, fd, (long)from, size, 0, 0);
    if (done == -4) continue;
    if (done <= 0) return;
    from += done, size -= done;
  }
}
static void say(const char *text) { write_all(2, text, length(text)); }

static volatile int child;
/* Ctrl+C and the like reach the whole group by themselves. Only what somebody sent to this process alone is passed on. */
static void pass(int number, int *info, void *context) {
  (void)context;
  if (child > 0 && number != CHLD && info[2] <= 0) call(SEND, child, number, 0, 0, 0);
}
static void on(int number, void (*handler)(int, int *, void *)) {
  Action action = { handler, 4 | RESTORER, back, 0 };
  call(ACTION, number, (long)&action, 0, 8, 0);
}
static const int PASSED[] = { HUP, INT, QUIT, TERM, USR1, TSTP, CHLD };
#define PASSED_COUNT ((int)(sizeof PASSED / sizeof *PASSED))
#define DEFAULT ((void (*)(int, int *, void *))0)
#define IGNORED ((void (*)(int, int *, void *))1)

static const char RESET[] =
  "\33[?2026l\33[<u\33[>4m\33[?1006l\33[?1003l\33[?1002l\33[?1000l\33[?1004l\33[?2004l\33[?2031l\33[?2048l\33]8;;\33\\"
  "\33[0m\33[?7h\33[?25h\33[0 q\33[?1049l\33[23;0t";

/*
 * What the program says can hold text from anywhere, such as a file name in an error. Control characters stand as \x1b, so that it
 * cannot move the cursor, set the title or fill the clipboard. Colours are left out. It comes in parts, so what is not
 * finished is kept for the next one.
 */
typedef struct { char wait[32]; int size, more; } Unfinished;
typedef void (*Taker)(void *where, const char *text, int size);
static void escaped(Taker take, void *where, const char *from, int size) {
  static const char digits[] = "0123456789abcdef";
  for (int i = 0; i < size; i++) {
    unsigned char byte = (unsigned char)from[i];
    char shown[4] = { '\\', 'x', digits[byte >> 4], digits[byte & 15] };
    if ((byte >= 0x20 && byte < 0x7f) || byte == '\n' || byte == '\t') take(where, from + i, 1);
    else take(where, shown, 4);
  }
}
static void clean(Unfinished *left, Taker take, void *where, const char *from, long size) {
  for (long i = 0; i < size; i++) {
    unsigned char byte = (unsigned char)from[i];
    char *wait = left->wait;
    if (left->size > 0 && wait[0] == '\33') {
      /* Only `ESC [ numbers m` is a colour. */
      int fits = left->size == 1 ? byte == '[' : (byte >= '0' && byte <= '9') || byte == ';' || byte == 'm';
      if (fits && left->size < (int)sizeof left->wait) {
        if (left->size > 1 && byte == 'm') left->size = 0;
        else wait[left->size++] = (char)byte;
        continue;
      }
      escaped(take, where, wait, left->size), left->size = 0;
    } else if (left->size > 0) {
      if ((byte & 0xc0) == 0x80) {
        wait[left->size++] = (char)byte;
        if (--left->more > 0) continue;
        /* 0x80 to 0x9f are control characters too, written as two bytes. */
        if ((unsigned char)wait[0] == 0xc2 && byte < 0xa0) escaped(take, where, wait + 1, 1);
        else take(where, wait, left->size);
        left->size = 0;
        continue;
      }
      escaped(take, where, wait, left->size), left->size = 0;
    }
    left->more = byte >= 0xf0 && byte < 0xf8 ? 3 : byte >= 0xe0 ? 2 : byte >= 0xc2 ? 1 : 0;
    if (byte >= 0xf8) left->more = 0;
    if (byte == '\33' || left->more > 0) wait[0] = (char)byte, left->size = 1;
    else escaped(take, where, from + i, 1);
  }
}

typedef struct { char text[HELD]; int size; } Text;
/* Said while the keyboard was as usual, so somebody could read it at once, and while the program drew. */
static Text seen, hidden;
static void keep(void *where, const char *part, int size) {
  Text *in = where;
  if (in->size + size > HELD) {
    /* A good part at once, or every further letter would move all of them. */
    int left = HELD / 2, gone = in->size - left;
    for (int i = 0; i < left; i++) in->text[i] = in->text[i + gone];
    in->size = left;
  }
  for (int i = 0; i < size; i++) in->text[in->size++] = part[i];
}
static Text now_shown;
static void show(void *where, const char *part, int size) {
  if (now_shown.size + size > HELD) write_all(2, now_shown.text, now_shown.size), now_shown.size = 0;
  keep(&now_shown, part, size);
  keep(where, part, size);
}
static void take(int from) {
  static char part[4096];
  static Unfinished left;
  for (;;) {
    long size = call(READ, from, (long)part, sizeof part, 0, 0);
    if (size == -4) continue;
    if (size <= 0) return;
    Keyboard now;
    int usual = call(IOCTL, 0, GET_KEYBOARD, (long)&now, 0, 0) != 0 || (now.lflag & CANONICAL);
    if (usual) clean(&left, show, &seen, part, size);
    else clean(&left, keep, &hidden, part, size);
    write_all(2, now_shown.text, now_shown.size), now_shown.size = 0;
  }
}

__attribute__((noreturn)) static void leave(int code) { for (;;) call(EXIT, code, 0, 0, 0, 0); }

__attribute__((noreturn, used)) void begin(word *stack) {
  long count = (long)stack[0];
  char **arguments = (char **)(stack + 1), **environment = arguments + count + 1;
  static char self[4200] = VARIABLES "_PARENT=", program[4200];
  int prefix = length(self), variables = 0;
  long size = call(READLINKAT, -100, (long)"/proc/self/exe", (long)(self + prefix), 4096, 0);
  if (size <= 0) say(NAME ": /proc is needed to start.\n"), leave(127);
  int slash = 0;
  for (int i = 0; i < size; i++) if ((program[i] = self[prefix + i]) == '/') slash = i + 1;
  const char *rest = "." NAME "/" NAME;
  for (int i = 0; i <= length(rest); i++) program[slash + i] = rest[i];

  /*
   * Bun wakes up to 57 times a second only to look whether there is something to clean up. Twice a minute is enough and costs
   * about 40 MB. The program takes away again what is named in …_SET, so that nothing it starts gets it.
   */
  static char timer[] = "BUN_GC_TIMER_INTERVAL=30000", set[] = VARIABLES "_SET=BUN_GC_TIMER_INTERVAL";
  int own_timer = 0;
  for (; environment[variables]; variables++) {
    int i = 0;
    while (timer[i] != '=' && environment[variables][i] == timer[i]) i++;
    if (timer[i] == '=' && environment[variables][i] == '=') own_timer = 1;
  }
  char *with[variables + 4];
  for (int i = 0; i < variables; i++) with[i] = environment[i];
  with[variables++] = self;
  if (!own_timer) with[variables++] = timer, with[variables++] = set;
  with[variables] = 0;

  Keyboard before, now;
  int channel[2] = { -1, -1 };
  int watched = call(IOCTL, 0, GET_KEYBOARD, (long)&before, 0, 0) == 0 && call(IOCTL, 1, GET_KEYBOARD, (long)&now, 0, 0) == 0;
  /* The update shows how far it is, for which its stderr has to be the terminal. */
  int listens = watched && call(IOCTL, 2, GET_KEYBOARD, (long)&now, 0, 0) == 0 && !(count > 1 && same(arguments[1], "update")) &&
    call(PIPE2, (long)channel, CLOSE_ON_EXEC, 0, 0, 0) == 0;
  word all = ~0ul, none = 0;
  if (watched) {
    call(MASK, SETMASK, (long)&all, 0, 8, 0);
    long made = call(CLONE, CHLD, 0, 0, 0, 0);
    if (made > 0) child = (int)made;
    else {
      /* In the child, or in the only process there can be: then the program does without a parent. */
      if (made == 0) {
        call(PRCTL, DIES_WITH_PARENT, TERM, 0, 0, 0);
        if (listens) call(DUP3, channel[1], 2, 0, 0, 0);
      }
      call(MASK, SETMASK, (long)&none, 0, 8, 0);
    }
  }
  if (!child) {
    call(EXECVE, (long)program, (long)arguments, (long)with, 0, 0);
    say(NAME ": "), say(program), say(" is missing or does not start. Install it again.\n");
    leave(127);
  }

  for (int i = 0; i < PASSED_COUNT; i++) on(PASSED[i], pass);
  on(TTOU, IGNORED), on(PIPE, IGNORED);
  if (listens) {
    call(CLOSE, channel[1], 0, 0, 0, 0);
    call(FCNTL, channel[0], 4, NONBLOCKING, 0, 0);
  }
  int status;
  for (;;) {
    long who = call(WAIT, child, (long)&status, UNTRACED | 1, 0, 0);
    if (who == child) {
      if ((status & 0xff) != 0x7f) break;
      call(MASK, SETMASK, (long)&none, 0, 8, 0);
      call(SEND, call(GETPID, 0, 0, 0, 0, 0), STOP, 0, 0, 0);
      call(SEND, child, CONT, 0, 0, 0);
      call(MASK, SETMASK, (long)&all, 0, 8, 0);
      continue;
    }
    if (listens) take(channel[0]);
    /* Signals only come in here, so none is missed between looking and waiting. */
    Poll poll = { channel[0], 1, 0 };
    if (call(PPOLL, (long)&poll, listens, 0, (long)&none, 8) > 0 && !(poll.revents & 1)) listens = 0;
  }
  if (listens) take(channel[0]);

  int number = status & 0x7f, code = number ? 128 + number : (status >> 8) & 0xff;
  /* Bun puts the keyboard back when it crashes, but not the screen. Then its last words are on the screen that goes away. */
  int broken = number || (call(IOCTL, 0, GET_KEYBOARD, (long)&now, 0, 0) == 0 && (before.lflag & CANONICAL) && !(now.lflag & CANONICAL));
  if (broken) {
    write_all(1, RESET, sizeof RESET - 1);
    call(IOCTL, 0, DROP_INPUT, 0, 0, 0);
    call(IOCTL, 0, SET_KEYBOARD, (long)&before, 0, 0);
  }
  if (code) write_all(2, hidden.text, hidden.size);
  if (number) {
    write_all(2, seen.text, seen.size);
    /* ^C ends an update or a list like any other program. */
    if (number != INT && number != TERM && number != HUP) say(number == KILL ? NAME " was killed. What you typed is kept.\n" : NAME " crashed. What you typed is kept.\n");
  }
  leave(code);
}
