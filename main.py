from pathlib import Path
import os
from flask import Flask, send_from_directory

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__, static_folder=None)


@app.get('/')
def index():
    return send_from_directory(BASE_DIR, 'index.html')


@app.get('/style.css')
def style():
    return send_from_directory(BASE_DIR, 'style.css')


@app.get('/script.js')
def script():
    return send_from_directory(BASE_DIR, 'script.js')


@app.get('/assets/<path:filename>')
def assets(filename):
    return send_from_directory(BASE_DIR / 'assets', filename)


if __name__ == '__main__':
    port = int(os.environ.get('SERVER_PORT', 57000))
    app.run(host='0.0.0.0', port=port, debug=False)
