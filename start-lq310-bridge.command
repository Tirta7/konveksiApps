#!/bin/bash
cd "$(dirname "$0")"
echo "Menyalakan Epson LQ-310 Print Bridge (http://127.0.0.1:9191)..."
node scripts/lq310-bridge.mjs
