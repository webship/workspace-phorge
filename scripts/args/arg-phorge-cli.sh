#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the Phorge site, in this folder.')
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help='Make the default accounts, or give them back their names, passwords and places in the sample project.')
parser.add_argument('-c', '--cancel-users',
                    action='store_true',
                    default=False,
                    help='Keep the default accounts from logging in (disabled); their work stays.')
parser.add_argument('-s', '--sample-content',
                    action='store_true',
                    default=False,
                    help='Add the sample tasks, when the site has no task yet.')
parser.add_argument('-t', '--tidy',
                    action='store_true',
                    default=False,
                    help='Destroy what a stopped test run left: the tasks titled "Webship test …" and the projects a test made.')
parser.add_argument('--connect',
                    dest='CONNECT',
                    default="_none_",
                    help='Point the dashboard at this site as the account named: a new Conduit API token of it, written into the plugin settings, never shown. Example: --connect member')
ARGEOF
