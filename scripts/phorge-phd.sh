#!/usr/bin/env bash
# Written by the Webship Workspace's Phorge plugin (webship/workspace-phorge): Phorge's daemons (phd: its task queue,
# its triggers, its search index), kept running beside the web server as the project's task (the core's rt_daemon).
# The task never ends by itself: it starts the daemons, checks them every 20 seconds and starts them again when they
# have ended (before the project's first start has made Phorge's storage, they cannot start: it tries again), and it
# stops them when it is asked to stop (TERM, INT or QUIT). The daemons may run in a container of their own, which the
# workspace's commands cannot reach, so the task speaks through files beside this script: phd.state says what it last
# found ("running <processes>", "waiting", "paused", "stopped", with the time), and while phd.pause is there (an import
# replaces Phorge's databases) the daemons are stopped and phd.paused says so.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
pause="${here}/phd.pause" ; paused="${here}/phd.paused" ; state="${here}/phd.state"
cd "${PHORGE_ROOT:-/var/www/html/phorge}" || exit 1
say() { printf '%s %s\n' "$1" "$(date -u +%FT%TZ)" > "${state}.new" && mv -f "${state}.new" "${state}" ; }
stop() { ./bin/phd stop > /dev/null 2>&1 ; rm -f "${paused}" ; say stopped ; exit 0 ; }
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
      say paused
    fi
    tick=0
  else
    [ -e "${paused}" ] && { rm -f "${paused}" ; tick=0 ; }
    if [ $(( tick % 10 )) -eq 0 ] ; then
      if ! out="$(./bin/phd status 2> /dev/null)" ; then
        ./bin/phd start > /dev/null 2>&1
        out="$(./bin/phd status 2> /dev/null)" || out=''
      fi
      if [ -n "${out}" ] ; then
        say "running $(printf '%s\n' "${out}" | grep -c 'phd-daemon')"
        said=''
      else
        say waiting
        if [ -z "${said}" ] ; then
          echo "Phorge's daemons could not start (is its storage made yet?): the task tries again every 20 seconds." >&2
          said=1
        fi
      fi
    fi
    tick=$(( tick + 1 ))
  fi
  sleep 2 &
  wait $!
done
