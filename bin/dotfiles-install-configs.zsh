#!/usr/bin/env zsh
# Lazygit config symlink

mkdir -p "$HOME/Library/Application Support/lazygit"
rm -f "$HOME/Library/Application Support/lazygit/config.yml"
ln -s "$HOME/.config/lazygit/config.yml" "$HOME/Library/Application Support/lazygit/config.yml"

# Portable app preferences only; preserve machine-local settings.
if [[ "$(uname -s)" == Darwin ]]; then
	"${${(%):-%x}:A:h}/rex-settings" apply
	"${${(%):-%x}:A:h}/hex-settings" apply
fi

# Rex CLI and zsh completion; silently skipped when Rex is not installed.
install_rex_cli() {
	emulate -L zsh
	local app rex_bin="" completion_file="$HOME/.local/share/rex/completion.zsh"
	local stable_rex_bin="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"
	# Prefer the server's stable install, which survives app renames and moves;
	# then /Applications; Spotlight also finds renamed or relocated copies.
	[[ -x "$stable_rex_bin" ]] && rex_bin="$stable_rex_bin"
	for app in /Applications/Rex*.app(N) \
		${(f)"$(mdfind "kMDItemCFBundleIdentifier == 'com.superlogical.rex'" 2>/dev/null)"}; do
		[[ -z "$rex_bin" ]] || break
		if [[ -x "$app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex" ]]; then
			rex_bin="$app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex"
			break
		fi
	done
	[[ -n "$rex_bin" ]] || return 0

	mkdir -p "$HOME/.local/bin" "${completion_file:h}"
	ln -sfn "$rex_bin" "$HOME/.local/bin/rex"
	local completion_tmp
	completion_tmp="$(mktemp "${completion_file}.XXXXXX")" || return 0
	if "$rex_bin" --autostart=false completion zsh >| "$completion_tmp" 2>/dev/null; then
		mv "$completion_tmp" "$completion_file"
	else
		rm -f "$completion_tmp"
	fi
}

if [[ "$(uname -s)" == Darwin ]]; then
	install_rex_cli
fi

# Plannotator identity
if command -v jq &>/dev/null; then
	mkdir -p "$HOME/.plannotator"
	typeset plannotator_config="$HOME/.plannotator/config.json"
	typeset plannotator_config_tmp
	plannotator_config_tmp="$(mktemp "${plannotator_config}.XXXXXX")"
	jq '.displayName = "Mark"' "$plannotator_config" 2>/dev/null >| "$plannotator_config_tmp" ||
		jq -n '{ displayName: "Mark" }' >| "$plannotator_config_tmp"
	mv "$plannotator_config_tmp" "$plannotator_config"
fi

# Hunk as git pager (replaces delta)
remove_git_config_values() {
	git config --global --unset-all "$@" || {
		local result=$?
		# With --unset-all, exit 5 means there were no matching values.
		(( result == 5 )) || return "$result"
	}
}

git config --global core.pager "hunk pager"
remove_git_config_values pager.diff
remove_git_config_values pager.show
remove_git_config_values pager.log
# Remove legacy delta theme include if present
remove_git_config_values --fixed-value include.path "~/.config/delta/themes/catppuccin-macchiato"

# Agency-managed agent integrations
if command -v agency &>/dev/null && command -v jq &>/dev/null; then
	agency workbase list --json |
		jq -r '.result.workbases[].path' |
		while IFS= read -r workbase; do
			agency --workbase "$workbase" integration sync
		done
fi

# Git aliases
git config --global alias.fixup 'commit --all --amend --no-edit --no-verify'
git config --global alias.recent '!git reflog | grep "checkout: moving" | awk "!seen[\$NF]++ {print \$NF}"'

# SolidCraft: merge only the requested preferences, and only when installed.
apply_solidcraft_settings() {
    emulate -L zsh
    local app
    for app in /Applications/SolidCraft.app "$HOME/Applications/SolidCraft.app" \
        ${(f)"$(mdfind "kMDItemCFBundleIdentifier == 'io.tangencylabs.solidcraft'" 2>/dev/null)"}; do
        [[ -x "$app/Contents/MacOS/SolidCraft" ]] || continue
        [[ -f "$HOME/Library/Application Support/SolidCraft/app.ron" ]] || return 0
        if [[ "$(osascript -e 'application id "io.tangencylabs.solidcraft" is running' 2>/dev/null)" != false ]]; then
            print -u2 -- "solidcraft-settings: quit SolidCraft and rerun the installer"
        elif ! command -v python3 >/dev/null 2>&1; then
            print -u2 -- "solidcraft-settings: python3 is required"
        else
            python3 "${${(%):-%x}:A:h}/solidcraft-settings.py" \
                "$HOME/Library/Application Support/SolidCraft/app.ron" || \
                print -u2 -- "solidcraft-settings: preferences were not applied"
        fi
        return 0
    done
}

if [[ "$(uname -s)" == Darwin ]]; then
    apply_solidcraft_settings
fi
