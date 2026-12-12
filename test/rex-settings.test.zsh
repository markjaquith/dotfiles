#!/usr/bin/env zsh
set -eo pipefail

repo_root=${0:A:h:h}
test_root=$(mktemp -d "${TMPDIR:-/tmp}/rex-settings-test.XXXXXX")
trap 'rm -rf "$test_root"' EXIT

mkdir -p "$test_root/bin" "$test_root/home/.config/rex"
cp "$repo_root/home/.config/rex/preferences.json" "$test_root/preferences.json"
ln -s "$test_root/preferences.json" "$test_root/home/.config/rex/preferences.json"

cat > "$test_root/bin/defaults" <<'MOCK'
#!/usr/bin/env zsh
if [[ "$1" == write ]]; then
	print -r -- "$*" >> "$REX_TEST_WRITES"
	exit 0
fi
if [[ "$1" == export ]]; then
	print '<plist version="1.0"><dict><key>Workspace.customThemes</key><data>'
	print -rn -- '[{"id":"custom-test","name":"Test Theme","palette":{}}]' | base64
	print '</data><key>Workspace.programActivityStatusPreferences</key><data>'
	print -rn -- '{"done":{"isEnabled":true}}' | base64
	print '</data><key>Workspace.hiddenChromeButtons</key><array><string>commandPalette</string></array></dict></plist>'
	exit 0
fi
[[ $# == 2 ]] && exit 0
case "$3" in
	Workspace.terminalFontName) print -r -- 'Test Font' ;;
	Workspace.terminalFontPointSize) print 14.5 ;;
	Workspace.terminalCellHeightPercent) print 40 ;;
	Workspace.usesStandardInactiveWindowPaneStyles) print 0 ;;
	rex.agents.names-sessions) print 1 ;;
	rex.client.remoteControl) print 0 ;;
	rex.server.run-mode) print bundled ;;
	SUScheduledCheckInterval) print 86400 ;;
	*) exit 1 ;;
esac
MOCK
cat > "$test_root/bin/rex" <<'MOCK'
#!/usr/bin/env zsh
if [[ "$*" == 'client ls --json' ]]; then
	print '{"clients":[
		{"client_id":"old","info":{"kind":"app"},"connection_state":"lost","principal":{"transport":"unix"}},
		{"client_id":"local","info":{"kind":"app"},"connection_state":"connected","principal":{"transport":"unix"}}
	]}'
	exit 0
fi
print -r -- "$*" >> "$REX_TEST_WRITES.live"
MOCK
cat > "$test_root/bin/pgrep" <<'MOCK'
#!/usr/bin/env zsh
exit "${REX_TEST_RUNNING:-1}"
MOCK
cat > "$test_root/bin/uname" <<'MOCK'
#!/usr/bin/env zsh
print Darwin
MOCK
chmod +x "$test_root/bin/"*
export HOME="$test_root/home" PATH="$test_root/bin:$PATH"
export REX_TEST_WRITES="$test_root/writes"
# Keep mise shims from finding the real user's untrusted configs above the repo.
cd "$test_root"

zsh "$repo_root/bin/rex-settings" check
zsh "$repo_root/bin/rex-settings" apply
[[ $(wc -l < "$REX_TEST_WRITES") -eq 43 ]]
[[ $(head -n 1 "$REX_TEST_WRITES") == 'write com.superlogical.rex Workspace.customThemes -data '* ]]
typeset restored_themes=$(head -n 1 "$REX_TEST_WRITES" | awk '{print $5}' | xxd -r -p)
jq -e --argjson restored "$restored_themes" '."Workspace.customThemes" == $restored' "$test_root/preferences.json" >/dev/null
grep -q -- 'Workspace.usesStandardInactiveWindowPaneStyles -bool true' "$REX_TEST_WRITES"
grep -q -- 'Workspace.appearance -string dark' "$REX_TEST_WRITES"
grep -q -- 'Workspace.terminalFontStyle -string Medium' "$REX_TEST_WRITES"
grep -q -- 'Workspace.terminalFontPointSize -float 14' "$REX_TEST_WRITES"
grep -q -- 'Workspace.terminalCellHeightPercent -float 40' "$REX_TEST_WRITES"
grep -q -- 'Workspace.terminalPaddingX -float 8' "$REX_TEST_WRITES"
grep -q -- 'Workspace.terminalPaddingY -float 8' "$REX_TEST_WRITES"
grep -q -- 'rex.agents.names-sessions -bool true' "$REX_TEST_WRITES"
grep -q -- 'rex.client.remoteControl -bool true' "$REX_TEST_WRITES"
grep -q -- 'rex.developer-mode-enabled -bool true' "$REX_TEST_WRITES"
grep -q -- 'rex.server.automatic-restart-enabled -bool true' "$REX_TEST_WRITES"
grep -q -- 'rex.server.block-plugin-reload-enabled -bool false' "$REX_TEST_WRITES"
grep -q -- 'rex.server.run-mode -string bundled' "$REX_TEST_WRITES"
grep -q -- 'SUEnableAutomaticChecks -bool true' "$REX_TEST_WRITES"
grep -q -- 'SUAutomaticallyUpdate -bool true' "$REX_TEST_WRITES"
grep -q -- 'SUScheduledCheckInterval -float 86400' "$REX_TEST_WRITES"
grep -q -- 'Workspace.paneHeaderVisibility -string always' "$REX_TEST_WRITES"
grep -q -- 'Workspace.showsPaneHeaders -bool true' "$REX_TEST_WRITES"
grep -qx -- 'write com.superlogical.rex Workspace.hiddenChromeButtons -array commandPalette' "$REX_TEST_WRITES"
typeset restored_activity=$(grep -- 'Workspace.programActivityStatusPreferences -data' "$REX_TEST_WRITES" | awk '{print $5}' | xxd -r -p)
jq -e --argjson restored "$restored_activity" '."Workspace.programActivityStatusPreferences" == $restored' "$test_root/preferences.json" >/dev/null

export REX_TEST_RUNNING=0
zsh "$repo_root/bin/rex-settings" apply-live
grep -Fxq -- '-C local do client.setting.interface.active_panes.active_border value=true' "$REX_TEST_WRITES.live"
grep -Fxq -- '-C local do client.setting.interface.active_panes.active_border_color value=accent' "$REX_TEST_WRITES.live"
grep -Fxq -- '-C local do client.setting.interface.active_panes.active_border_animation value=fade' "$REX_TEST_WRITES.live"
if zsh "$repo_root/bin/rex-settings" apply >/dev/null 2>&1; then
	print -u2 -- 'FAIL: apply allowed while Rex was running'
	exit 1
fi
[[ $(wc -l < "$REX_TEST_WRITES") -eq 43 ]]
unset REX_TEST_RUNNING

jq '. + {"rex.client.label": "device-specific"}' "$test_root/preferences.json" > "$test_root/bad.json"
cat "$test_root/bad.json" > "$test_root/preferences.json"
if zsh "$repo_root/bin/rex-settings" apply >/dev/null 2>&1; then
	print -u2 -- 'FAIL: accepted a device-specific key'
	exit 1
fi
[[ $(wc -l < "$REX_TEST_WRITES") -eq 43 ]]

for local_key in rex.server.tailnet-enabled rex.server.web-client-origin-patterns; do
	jq --arg key "$local_key" '{($key): true}' > "$test_root/preferences.json"
	if zsh "$repo_root/bin/rex-settings" check >/dev/null 2>&1; then
		print -u2 -- "FAIL: accepted device-local key $local_key"
		exit 1
	fi
done

print '{"Workspace.usesStandardInactiveWindowPaneStyles":"true"}' > "$test_root/preferences.json"
if zsh "$repo_root/bin/rex-settings" check >/dev/null 2>&1; then
	print -u2 -- 'FAIL: accepted a mistyped boolean'
	exit 1
fi

print '{"Workspace.terminalCellHeightPercent":"40"}' > "$test_root/preferences.json"
if zsh "$repo_root/bin/rex-settings" check >/dev/null 2>&1; then
	print -u2 -- 'FAIL: accepted a mistyped number'
	exit 1
fi

print '{"Workspace.hiddenChromeButtons":"commandPalette"}' > "$test_root/preferences.json"
if zsh "$repo_root/bin/rex-settings" check >/dev/null 2>&1; then
	print -u2 -- 'FAIL: accepted mistyped string array'
	exit 1
fi

print '{"Workspace.customThemes":"not an array"}' > "$test_root/preferences.json"
if zsh "$repo_root/bin/rex-settings" check >/dev/null 2>&1; then
	print -u2 -- 'FAIL: accepted mistyped theme data'
	exit 1
fi

zsh "$repo_root/bin/rex-settings" capture
[[ -L "$HOME/.config/rex/preferences.json" ]]
jq -e '. == {"Workspace.terminalFontName": "Test Font", "Workspace.terminalFontPointSize": 14.5, "Workspace.terminalCellHeightPercent": 40, "Workspace.usesStandardInactiveWindowPaneStyles": false, "rex.agents.names-sessions": true, "rex.client.remoteControl": false, "rex.server.run-mode": "bundled", "SUScheduledCheckInterval": 86400, "Workspace.customThemes": [{"id":"custom-test","name":"Test Theme","palette":{}}], "Workspace.programActivityStatusPreferences": {"done":{"isEnabled":true}}, "Workspace.hiddenChromeButtons": ["commandPalette"]}' "$test_root/preferences.json" >/dev/null
zsh "$repo_root/bin/rex-settings" check
zsh "$repo_root/bin/rex-settings" apply
[[ $(wc -l < "$REX_TEST_WRITES") -eq 54 ]]
grep -q -- 'Workspace.terminalFontPointSize -float 14.5' "$REX_TEST_WRITES"
grep -q -- 'Workspace.usesStandardInactiveWindowPaneStyles -bool false' "$REX_TEST_WRITES"

print -- 'rex-settings tests passed'
