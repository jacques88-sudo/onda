#!/bin/bash
# Every part of the test, one after the other; fails when one of them does.
bad=0
for part in first again offline published; do
  echo "== $part"
  timeout 330 node android/test/app.cjs $part "$1" "$2" 2>&1 || bad=1
done > >(tee "$2/test.txt")
exit $bad
