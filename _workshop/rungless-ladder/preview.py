"""Run with Python 3.8+ in a dedicated draft checkout. Use --offline for local edits only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib
import subprocess
import sys
import threading
import webbrowser

folder = Path(__file__).resolve().parent
source = folder / 'index.html'
branch = 'drafts/rungless-ladder'
url = 'http://127.0.0.1:8765/'

def git(*args):
    return subprocess.check_output(['git', *args], cwd=folder, text=True, timeout=30).strip()

def sync():
    while not stopped.wait(12):
        try:
            if git('branch', '--show-current') != branch or git('status', '--porcelain'):
                print('Automatic updates paused. Check your branch and local edits.')
                continue
            git('fetch', '--quiet', '--no-tags', 'origin', branch)
            if git('rev-parse', 'HEAD') != git('rev-parse', 'FETCH_HEAD'):
                git('merge', '--ff-only', 'FETCH_HEAD')
                print('Updated draft.')
        except (OSError, subprocess.SubprocessError) as error:
            print('Sync failed. Keeping local preview and retrying.', error)

# Add live reload only in the local server response. The published HTML stands alone.
watch = b"""<script>
const saved = sessionStorage.getItem('ladder-page')
if (saved && /^[0-3]$/.test(saved)) {page = Number(saved); draw()}
addEventListener('pagehide', () => sessionStorage.setItem('ladder-page', page))
setInterval(async () => {
  try {
    const res = await fetch('/version', {cache:'no-store'})
    if (res.ok && await res.text() !== 'VERSION') location.reload()
  } catch { /* Server restarting */ }
}, 1000)
</script>"""

class Preview(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get('Host') != url.split('/')[2] or self.path not in ('/', '/version'):
            return self.send_error(404)
        html = source.read_bytes()
        version = hashlib.sha256(html).hexdigest().encode()
        home = self.path == '/'
        body = html.replace(b'</html>', watch.replace(b'VERSION',version)+b'</html>') if home else version
        self.send_response(200)
        self.send_header('Content-Type', ('text/html' if home else 'text/plain') + '; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass

if __name__ == '__main__':
    stopped = threading.Event()
    with ThreadingHTTPServer(('127.0.0.1', 8765), Preview) as server:
        if '--offline' not in sys.argv:
            threading.Thread(target=sync, daemon=True).start()
        print(url, '— Ctrl+C to stop', flush=True)
        if '--no-open' not in sys.argv:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            stopped.set()
