#!/usr/bin/env python3
"""Measure a static host on loopback with two HTTP treatments of the gzip packets."""
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css',
         '.mjs': 'text/javascript', '.gz': 'application/octet-stream'}
SITE = {'index.html', 'viewer.css', 'viewer.mjs', 'harbour.mjs',
        'packs/talvisatama.harbour.gz', 'packs/kipinakoski.harbour.gz'}


class Static(BaseHTTPRequestHandler):
    def do_GET(self):
        name = self.path.lstrip('/') or 'index.html'
        if name not in SITE:
            self.send_error(404)
            return
        path = ROOT / name
        body = path.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', TYPES[path.suffix])
        # Each trial gets a fresh browser context with a private immutable edition.
        self.send_header('Cache-Control', 'public, max-age=31536000, immutable')
        self.send_header('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'")
        if path.suffix == '.gz' and self.server.mode == 'http-gzip':
            self.send_header('Content-Encoding', 'gzip')
        elif path.suffix != '.gz' and self.server.mode != 'raw':
            self.send_header('Content-Encoding', 'gzip')
            body = gzip.compress(body, compresslevel=9, mtime=0)
        self.server.requests.append((name, len(body)))
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def trial(browser, server, mode):
    server.mode, server.requests = mode, []
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    expect(page.locator('#count')).to_have_text('81,910 pixels differ', timeout=20000)
    assert len(server.requests) == 5, server.requests
    cold = sum(n for _, n in server.requests)
    page.context.set_offline(True)
    page.get_by_text('11:30 · Windows').click()
    expect(page.locator('#count')).to_have_text('14,752 pixels differ')
    page.locator('#play').click()
    expect(page.locator('#clock')).not_to_have_text('11:30')
    page.locator('#play').click()
    page.context.set_offline(False)
    assert len(server.requests) == 5
    page.get_by_text('Kipinäkoski').click()
    expect(page.locator('#count')).to_have_text('78,241 pixels differ', timeout=20000)
    assert len(server.requests) == 6 and server.requests[-1][0] == 'packs/kipinakoski.harbour.gz'
    page.get_by_text('Talvisatama').click()
    expect(page.locator('#count')).to_have_text('81,910 pixels differ', timeout=20000)
    assert len(server.requests) == 6
    assert not errors, errors
    page.close()
    print(json.dumps(dict(mode=mode, harbourPageBodyBytes=cold, serverRequests=server.requests)))


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server, sync_playwright() as runtime:
        chrome = os.getenv('TEST_CHROME') or shutil.which('chromium')
        browser = runtime.chromium.launch(executable_path=chrome)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        try:
            for mode in ('raw', 'opaque', 'http-gzip'):
                trial(browser, server, mode)
        finally:
            server.shutdown()
            worker.join()
            browser.close()
