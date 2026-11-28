#!/usr/bin/env bash
# Written by the Webship Workspace's Phorge plugin (webship/workspace-phorge): Phorge's daemons (phd: its task queue,
# its triggers, its search index), kept running beside the web server as the project's task (the core's rt_daemon).
# The task never ends by itself: it starts the daemons, checks them every 20 seconds and starts them again when they
# have ended (before the project's first start has made Phorge's storage, they cannot start: it tries again), and it
# stops them when it is asked to stop (TERM, INT or QUIT). An import pauses them: while phd.pause is beside this script,
# the daemons are stopped and phd.paused says so, since the daemons may run in a container of their own, which the
# import's commands cannot reach.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pause="${here}/phd.pause" ; paused="${here}/phd.paused"
cd "${PHORGE_ROOT:-/var/www/html/phorge}" || exit 1
stop() { ./bin/phd stop > /dev/null 2>&1 ; rm -f "${paused}" ; exit 0 ; }
trap stop TERM INT QUIT
# Daemons a stopped container left behind are gone with it; any still listed are stopped first.
./bin/phd stop > /dev/null 2>&1
rm -f "${paused}"
tick=0 ; said=''
while true ; do
  if [ -e "${pause}" ] ; then
    if [ ! -e "${paused}" ] ; then
      ./bin/phd stop > /dev/null 2>&1
      : > "${paused}"
    fi
    tick=0
  else
    [ -e "${paused}" ] && { rm -f "${paused}" ; tick=0 ; }
    if [ $(( tick % 10 )) -eq 0 ] && ! ./bin/phd status > /dev/null 2>&1 ; then
      if ./bin/phd start > /dev/null 2>&1 ; then
        said=''
      elif [ -z "${said}" ] ; then
        echo "Phorge's daemons could not start (is its storage made yet?): the task tries again every 20 seconds." >&2
        said=1
      fi
    fi
    tick=$(( tick + 1 ))
  fi
  sleep 2 &
  wait $!
done
