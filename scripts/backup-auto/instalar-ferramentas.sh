#!/usr/bin/env bash
# Instala no runner do GitHub (Ubuntu 24.04) o cliente do PostgreSQL 18
# (repositório oficial PGDG), o age e o rclone.
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -qq
sudo apt-get install -y -qq postgresql-common age rclone jq > /dev/null
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y > /dev/null
sudo apt-get install -y -qq postgresql-client-18 > /dev/null
/usr/lib/postgresql/18/bin/pg_dump --version
age --version
rclone version | head -1
