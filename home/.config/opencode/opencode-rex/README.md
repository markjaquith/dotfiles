# opencode-rex

Done/error status, session resume and clean tab titles for [OpenCode](https://opencode.ai) running inside [Rex](https://www.superlogical.com). Rex's own notifications then cover every state, your OpenCode tabs come back after Rex restarts, and they stay on their session when OpenCode's server restarts.

OpenCode already tells Rex when a session is working or blocked (waiting for a permission or an answer), over [OSC 7501](https://www.superlogical.com/rex/docs/build/program-status). It never says done or error, so a finished session in a background tab looks idle. This plugin adds both. With it, Rex handles all of these:

| Event | Rex notification | Tab |
| --- | --- | --- |
| Session finished | `opencode - Done`, the session title, and a plain-text preview of the reply | Flagged until you open it |
| Session failed | An error notification with the session title and "Session failed" | Flagged until you open it |
| Permission requested | `opencode - Waiting for an answer` (sent by OpenCode's own report) | Blocked |
| Question asked | `opencode - Waiting for an answer` (sent by OpenCode's own report) | Blocked |

Turn on **Rex → Settings → Notifications → Program Activity → Show system notifications** to get the notifications. Rex sends them while you're away from Rex; while Rex is in front it shows the tab indicators instead.

## Install

1. Clone the plugin:

   ```sh
   git clone https://github.com/apoorvdarshan/opencode-rex ~/.config/opencode/tui-plugins/opencode-rex
   ```

2. Add it to `~/.config/opencode/cli.json`, and turn off OpenCode's built-in notifier so you don't get a second notification:

   ```json
   {
     "plugins": [
       "./tui-plugins/opencode-rex",
       "-opencode.notifications"
     ]
   }
   ```

   Point `plugins` at the folder, not at the `.mjs` file.

3. Open OpenCode in a new Rex tab.

The status part runs only inside Rex (when `REX_BLOCK` or `REX_SESSION` is set, or `TERM_PROGRAM` is `rex`). Pass `{ "force": true }` as the plugin's options to run it anyway, or `{ "status": false }` to turn it off.

## Sessions come back after Rex restarts

Rex restores its tabs after an update, a crash or a reboot, and starts a program again when that program has told it how. OpenCode doesn't tell it, so an OpenCode tab comes back as an empty shell.

This plugin tells Rex, with the [Program Resume Protocol](https://www.superlogical.com/rex/docs/build/program-resume) (OSC 7577). It reports `opencode --session <id>` for the session on screen, which is the command Rex's built-in `opencode` resume rule trusts. After a restart, each tab reopens its own session.

- It reports again whenever you switch to another session.
- With no session on screen, such as on the home screen, it removes the report, and that tab comes back as a shell.
- A subagent's view comes back as the conversation it belongs to.
- When you quit OpenCode, Rex drops the report by itself.

Rex decides whether to resume. `rex config check` lists the rule, and the `resume.trust.opencode` setting in Rex's `init.lua` changes or removes it. To see what a restart would run for a pane, call `rex block call -b BLOCK program_resume_records`.

This part works in any terminal that implements the protocol, which is how it finds out: the terminal sets `OSC7577_TOKEN`. OpenCode 2.5 and later remove that token from their environment at startup, before plugins load, so the plugin reads it from the environment its own OpenCode process was started with (`ps -E` on that one process). It never passes the token on, and takes it out of the environment of what OpenCode starts afterwards, as the protocol asks. Pass `{ "resume": false }` as the plugin's options to turn it off.

## Tabs stay on their session when OpenCode's server restarts

When OpenCode's background server restarts (an update, `opencode service restart`) or the connection drops, every open TUI reconnects and reads its session again. If that one read fails because the server is still starting, OpenCode leaves the session for the home screen, where your next prompt starts a new session ([#59542](https://github.com/anomalyco/opencode/issues/59542), [#63359](https://github.com/anomalyco/opencode/issues/63359)). The conversation is intact; the tab has only lost its place.

This plugin puts the tab back. When the session on screen gives way to the home screen around a reconnect, it waits until the server answers for that session and returns to it, usually within a second.

- Leaving a session yourself takes a key press or a click, so that is never undone.
- A key press or a click while it is on its way back calls it off, so it never takes the screen from you while you type.
- It gives up a minute after the reconnect, or when the session no longer exists.
- This part works in any terminal, not only Rex.

Pass `{ "return": false }` as the plugin's options to turn it off. Once OpenCode recovers by itself, this part has nothing left to do.

## Drop the "OC | " title prefix

OpenCode hardcodes `OC | ` in front of the session title it sets as the terminal title, which Rex shows on every tab. Turn OpenCode's own title off in `cli.json` and this plugin sets the plain session title instead:

```json
{
  "terminal": { "title": false }
}
```

To keep OpenCode's title, leave that out and pass `{ "title": false }` as the plugin's options.

## Credits

The done/error status is adapted from [opencode-rex-status](https://github.com/martinmiglio/opencode-rex-status) by Martin Miglio (MIT). If you used that plugin, remove it from `cli.json` so the status isn't reported twice.

Requires OpenCode 2.2 or later. Staying on a session was tested with OpenCode 2.5.1; on a version that can't do it, that part stays off.

## License

MIT
