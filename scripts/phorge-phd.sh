#!/usr/bin/env bash
# Written by the Webship Workspace's Phorge plugin (webship/workspace-phorge): Phorge's daemons (phd: its task queue,
# its triggers, its search index), kept running beside the web server as the project's task (the core's rt_daemon). The
# task starts them, watches them every 20 seconds, and stops them when it is asked to stop (TERM, INT or QUIT); if they
# end by themselves the task ends too, and the runtime starts it again.
cd "${PHORGE_ROOT:-/var/www/html/phorge}" || exit 1
stop() { ./bin/phd stop > /dev/null 2>&1 ; exit 0 ; }
trap stop TERM INT QUIT
# Daemons a stopped container left behind are gone with it; any still listed are stopped first.
./bin/phd stop > /dev/null 2>&1
./bin/phd start || exit 1
while ./bin/phd status > /dev/null 2>&1 ; do
  sleep 20 &
  wait $!
done
echo "Phorge's daemons ended by themselves." >&2
exit 1
