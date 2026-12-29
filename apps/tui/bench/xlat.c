// Key to pixel latency and flicker in a real terminal. cc -O2 xlat.c -lX11 -lXtst -o xlat
// xlat latency X Y W H N : types x / BackSpace and waits until the rectangle (inside the focused window) changes.
// xlat flicker X Y W H SECONDS : samples the rectangle, which must stay still, and counts different frames.
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <X11/extensions/XTest.h>
#include <X11/keysym.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
static int cmp(const void *a, const void *b) { double d = *(double *)a - *(double *)b; return d < 0 ? -1 : d > 0; }
static Display *d; static int X, Y, W, H;
static unsigned long hash(void) { XImage *i = XGetImage(d, DefaultRootWindow(d), X, Y, W, H, AllPlanes, ZPixmap); unsigned long h = 5381; unsigned *p = (unsigned *)i->data; for (int k = 0; k < W * H; k++) h = h * 33 ^ p[k]; XDestroyImage(i); return h; }
int main(int c, char **v) {
  d = XOpenDisplay(0); X = atoi(v[2]); Y = atoi(v[3]); W = atoi(v[4]); H = atoi(v[5]); int n = atoi(v[6]); srand(1);
  if (!strcmp(v[1], "flicker")) { unsigned long r = hash(); int bad = 0, k = 0; double e = now() + n * 1e3; while (now() < e) { k++; bad += hash() != r; } printf("{\"samples\":%d,\"different\":%d}\n", k, bad); return 0; }
  double *l = malloc(sizeof(double) * n); int got = 0, lost = 0; KeyCode x = XKeysymToKeycode(d, XK_x), b = XKeysymToKeycode(d, XK_BackSpace);
  for (int i = 0; i < n; i++) { KeyCode k = i % 2 ? b : x; usleep(60000 + rand() % 60000); unsigned long r = hash(); double t = now(); XTestFakeKeyEvent(d, k, 1, 0); XTestFakeKeyEvent(d, k, 0, 0); XFlush(d); int ok = 0; while (now() - t < 1000) if (hash() != r) { ok = 1; break; } if (ok) l[got++] = now() - t; else lost++; }
  qsort(l, got, sizeof(double), cmp); if (got) printf("{\"median\":%.1f,\"p95\":%.1f,\"p99\":%.1f,\"lost\":%d}\n", l[got / 2], l[got * 95 / 100], l[got * 99 / 100], lost); else printf("{\"lost\":%d}\n", lost); return 0;
}
