#!/bin/sh
set -eu

(
  until mc alias set local http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1; do
    sleep 2
  done

  mc mb --ignore-existing "local/$S3_BUCKET"
  mc anonymous set none "local/$S3_BUCKET"
) &

exec silo server /data --console-address ":9001"
