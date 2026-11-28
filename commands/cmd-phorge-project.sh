#!/usr/bin/env bash

# workspace-name: Phorge (software development platform)

# Installed by the Phorge plugin (plugins.sh --install phorge); __WORKSPACE__ is the workspace it was installed into.
#
# Build a Phorge site in containers on the Workspace's php stack (Apache, PHP and MariaDB), from Phorge's code at the
# commits the plugin pins, its daemons kept running beside the web server: on DDEV at https://<name>.ddev.site. With
# --install its username and password provider and the workspace account as its administrator; with --add-users the
# default accounts and the sample project Webship site with its workboard; with --sample-content its tasks, with an
# assignee, subscribers and comments.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="phorge";
distribution_title="Phorge";

ARGPARSE_DESCRIPTION="Build a ${distribution_title} site in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/phorge/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/phorge/args/arg-phorge.sh || exit 1 ;

shift $#;

phorge_build ;
