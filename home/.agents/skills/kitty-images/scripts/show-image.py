#!/usr/bin/env python3
"""Draw an image with the Kitty graphics protocol, fit to the pane, and hold."""

import base64
import fcntl
import os
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import threading


def png_bytes(path):
	with open(path, "rb") as f:
		data = f.read()
	if data[:8] == b"\x89PNG\r\n\x1a\n":
		return data
	magick = shutil.which("magick")
	if not magick:
		sys.exit(f"{path} is not a PNG and ImageMagick is unavailable")
	with tempfile.NamedTemporaryFile(suffix=".png") as tmp:
		subprocess.run([magick, f"{path}[0]", tmp.name], check=True)
		with open(tmp.name, "rb") as f:
			return f.read()


def png_size(data):
	return struct.unpack(">II", data[16:24])


def window_size():
	try:
		packed = fcntl.ioctl(sys.stdout.fileno(), termios.TIOCGWINSZ, b"\0" * 8)
		rows, cols, xpix, ypix = struct.unpack("HHHH", packed)
	except OSError:
		size = shutil.get_terminal_size()
		rows, cols, xpix, ypix = size.lines, size.columns, 0, 0
	return rows, cols, xpix, ypix


def fit_cells(img_w, img_h, rows, cols, xpix, ypix):
	# Constrain only the limiting axis. Kitty preserves the aspect ratio
	# without rounding the other dimension to a whole number of cells.
	if xpix and ypix and xpix * img_h * rows > ypix * (rows - 1) * img_w:
		return f"r={max(rows - 1, 1)}"
	return f"c={max(cols, 1)}"


def draw(payload, size):
	out = sys.stdout.buffer
	# Remove the previous image and keep the cursor at the origin.
	out.write(b"\x1b_Ga=d,d=I,i=1,q=2;\x1b\\\x1b[2J\x1b[H")
	for offset in range(0, len(payload), 4096):
		chunk = payload[offset : offset + 4096]
		more = int(offset + len(chunk) < len(payload))
		control = f"a=T,i=1,C=1,f=100,q=2,{size},m={more}" if offset == 0 else f"m={more}"
		out.write(b"\x1b_G" + control.encode() + b";" + chunk + b"\x1b\\")
	out.flush()


def main():
	if len(sys.argv) < 2:
		sys.exit("usage: show-image.py IMAGE [CAPTION]")
	path = sys.argv[1]
	caption = sys.argv[2] if len(sys.argv) > 2 else os.path.basename(path)
	data = png_bytes(path)
	img_w, img_h = png_size(data)
	payload = base64.standard_b64encode(data)
	# Rex can start a split at 80x24 before the client reports its real size.
	resized = threading.Event()
	signal.signal(signal.SIGWINCH, lambda *_: resized.set())
	try:
		while True:
			resized.clear()
			rows, cols, xpix, ypix = window_size()
			draw(payload, fit_cells(img_w, img_h, rows, cols, xpix, ypix))
			if rows > 1:
				sys.stdout.write(f"\x1b[{rows};1H{caption[:cols]}")
				sys.stdout.flush()
			resized.wait()
	except KeyboardInterrupt:
		pass


if __name__ == "__main__":
	main()
