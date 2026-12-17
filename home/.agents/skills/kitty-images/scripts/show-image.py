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
	if not (xpix and ypix):
		return cols, None
	cell_w, cell_h = xpix / cols, ypix / rows
	# Leave the last row for the caption.
	rows = max(rows - 1, 1)
	scale = min(cols * cell_w / img_w, rows * cell_h / img_h)
	return max(int(img_w * scale / cell_w), 1), max(int(img_h * scale / cell_h), 1)


def draw(data, cols, rows):
	payload = base64.standard_b64encode(data)
	size = f"c={cols}" + (f",r={rows}" if rows else "")
	out = sys.stdout.buffer
	chunks = [payload[i : i + 4096] for i in range(0, len(payload), 4096)]
	for index, chunk in enumerate(chunks):
		more = 1 if index < len(chunks) - 1 else 0
		control = f"a=T,f=100,q=2,{size},m={more}" if index == 0 else f"m={more}"
		out.write(b"\x1b_G" + control.encode() + b";" + chunk + b"\x1b\\")
	out.flush()


def main():
	if len(sys.argv) < 2:
		sys.exit("usage: show-image.py IMAGE [CAPTION]")
	path = sys.argv[1]
	caption = sys.argv[2] if len(sys.argv) > 2 else os.path.basename(path)
	data = png_bytes(path)
	img_w, img_h = png_size(data)
	cols, rows = fit_cells(img_w, img_h, *window_size())
	sys.stdout.write("\x1b[2J\x1b[H")
	sys.stdout.flush()
	draw(data, cols, rows)
	sys.stdout.write(f"\r\n{caption}")
	sys.stdout.flush()
	try:
		signal.pause()
	except KeyboardInterrupt:
		pass


if __name__ == "__main__":
	main()
