---
name: kitty-images
description: Use when the user asks to see, show, view, open, or preview images, screenshots, or image renders (generated images, rendered diagrams, UI captures)
---

# Kitty images

Show images inline in Rex split panes beside your own pane. Each image gets
its own pane, drawn with the Kitty graphics protocol. Use the `rex` skill for
general Rex details.

## Layout

Anchor every layout to your own pane (`$REX_BLOCK` in `$REX_SESSION`), not to
whatever pane the user has focused.

**One image:** put it in a single pane below the agent pane.

```text
---------------------
AGENT PANE
---------------------
img: Login mock
---------------------
```

**Two or more images:** put them in a column to the right of the agent pane,
one pane per image, stacked top to bottom with equal heights.

```text
--------------------------------
AGENT  | img: Login mock
PANE   |-----------------------
       | img: Signup mock
       |-----------------------
       | img: Reset mock, etc.
--------------------------------
```

Never put two images in one pane.

## Name every pane

Pass `--label` on every split. Use `img: <short name>`, where the short name
comes from the image's subject or filename, for example `img: Login mock` or
`img: Chart v2`. Make each name unique within the set so the user can refer to
it ("make Signup mock darker"). When you show the images, list the pane names
and what each one contains in your reply. If you regenerate an image, keep its
name, or say clearly what the new name is.

## Draw images

Run the bundled script in each pane. It converts non-PNG images with
ImageMagick, fits the image to the pane while keeping its aspect ratio, prints
a caption on the last row, and waits so the image stays on screen:

```sh
script="$HOME/.agents/skills/kitty-images/scripts/show-image.py"
```

Pass absolute image paths, because the pane may start in another directory.

## Open the panes

Always pass `--focus=false` so the user's focus stays put, and save each
returned `.block_ids[0]`.

One image:

```sh
rex split -s "$REX_SESSION" -b "$REX_BLOCK" --split=below --ratio 50 \
  --label 'img: Login mock' --focus=false --json \
  -- python3 "$script" /abs/path/login.png 'img: Login mock'
```

Several images: split right of your pane for the first image, then split each
new image below the previous image pane. To make the panes equal, give the new
pane `100 * remaining / (remaining + 1)` percent, where `remaining` counts the
images still to place, including the new one. For three images:

```sh
first=$(rex split -s "$REX_SESSION" -b "$REX_BLOCK" --split=right --ratio 50 \
  --label 'img: Login mock' --focus=false --json \
  -- python3 "$script" /abs/login.png 'img: Login mock' | jq -er '.block_ids[0]')

second=$(rex split -s "$REX_SESSION" -b "$first" --split=below --ratio 67 \
  --label 'img: Signup mock' --focus=false --json \
  -- python3 "$script" /abs/signup.png 'img: Signup mock' | jq -er '.block_ids[0]')

third=$(rex split -s "$REX_SESSION" -b "$second" --split=below --ratio 50 \
  --label 'img: Reset mock' --focus=false --json \
  -- python3 "$script" /abs/reset.png 'img: Reset mock' | jq -er '.block_ids[0]')
```

The script automatically refits the image when Rex resizes the pane, including
when you add more splits to the column.

## Clean up

Image panes belong to you; manage their lifecycle.

- **Close old image panes only when new images replace them**, such as a
  regenerated render or a new version of the same image. Close the replaced
  panes first, then open the new ones. Keep old panes that are still relevant
  alongside the new ones. To keep heights even, rebuild the column with the
  kept images, under the same names, plus the new ones. When a single image
  below the agent pane gains company, switch to the right-hand column layout.
- **Close image panes when the user asks, or when it is clear both that the
  user is done with them and that the topic has moved on.** If in doubt, leave
  them open.
- Find your image panes by the block IDs you saved. If you lost them, list the
  panes in your window whose labels start with `img: `:

```sh
window=$(rex block inspect -s "$REX_SESSION" "$REX_BLOCK" --json | jq -er '.block.window_id')
rex block ls -s "$REX_SESSION" --json |
  jq -r --arg w "$window" '.blocks[] | select(.window_id == $w and (.label // "" | startswith("img: "))) | .block_id'
```

Close them with:

```sh
rex block close -s "$REX_SESSION" "$block_id"...
```

Close only image panes you created. Never close your own pane or panes the user
opened.
