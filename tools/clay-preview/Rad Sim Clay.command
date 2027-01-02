#!/bin/zsh
set -e
cd "${0:A:h}/dist"
exec python3 - <<'PY'
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import webbrowser
with ThreadingHTTPServer(('127.0.0.1',0),SimpleHTTPRequestHandler) as server:
    url = f'http://127.0.0.1:{server.server_port}/#/body'
    print('Rad Sim · Clay preview',url,flush=True)
    print('Press Control-C to close the preview.',flush=True)
    webbrowser.open(url)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
PY
