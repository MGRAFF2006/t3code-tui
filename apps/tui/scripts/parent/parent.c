/*
 * Not built or used yet: planned for after the first release. A parent that only waits, and puts the terminal back when
 * the program was killed or crashed, which it cannot do itself. PROGRAM names the real program.
 *   musl-gcc -Os -static -s parent.c -o parent
 * Measured 2026-12-30 on x64: 21 kB, 36 kB of memory, no measurable start time. After SIGKILL, a crash, SIGTERM, and stop
 * and `fg` the terminal was as before. Still open: the crash text of Bun is lost with the screen it was written on.
 */
#define _GNU_SOURCE
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <termios.h>
#include <unistd.h>
static volatile pid_t child;
static void pass(int s){ if(child>0) kill(child,s); }
int main(int c,char**v){ struct termios t; int tty=!tcgetattr(0,&t); char*p=getenv("PROGRAM"); (void)c;
  int s[]={SIGTERM,SIGHUP,SIGINT,SIGQUIT,SIGUSR1}; for(int i=0;i<5;i++) signal(s[i],pass);
  child=fork(); if(!child){ for(int i=0;i<5;i++) signal(s[i],SIG_DFL); v[0]=p; execv(p,v); _exit(127); }
  int st; for(;;){ if(waitpid(child,&st,WUNTRACED)<0) continue; if(WIFSTOPPED(st)){ raise(SIGSTOP); kill(child,SIGCONT); continue; } break; }
  if(WIFSIGNALED(st)){ if(tty){ static const char r[]="\33[?2026l\33[<u\33[>4m\33[?1006l\33[?1002l\33[?1004l\33[?2004l\33[?2031l\33[?2048l\33]8;;\33\\\33[0m\33[?7h\33[?25h\33[0 q\33[?1049l\33[23;0t"; write(1,r,sizeof r-1); tcflush(0,TCIFLUSH); tcsetattr(0,TCSADRAIN,&t);} return 128+WTERMSIG(st);} return WEXITSTATUS(st); }
