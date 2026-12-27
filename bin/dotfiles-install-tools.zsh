#!/usr/bin/env zsh
# Manual tool installs

# OpenCode
zsh "${0:A:h}/dotfiles-install-opencode.zsh" || exit $?

# Pin the installer, which verifies the latest Blood release before extraction.
if [[ ! -x "$HOME/.blood/bin/blood" ]]; then
	blood_installer=$(curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/4cbc71107d294cf37efdfdc9732e601125c42008/tools/install/install.sh) || exit $?
	sh -s -- --root "$HOME/.blood" <<< "$blood_installer" || exit $?
fi

# Install Laravel CLI separately from Herd. The shell handles PATH ordering.
if [[ ! -x "$HOME/.laravel/bin/laravel" ]]; then
	laravel_installer=$(curl -fsSL https://laravel.com/install.sh) || exit $?
	LARAVEL_CLI_NO_MODIFY_PATH=1 sh -s <<< "$laravel_installer" || exit $?
fi

# fx
if ! command -v fx &>/dev/null; then
	curl -fsSL https://fx.sh/setup.sh | bash
fi

# GitHub CLI extensions
if command -v gh &>/dev/null; then
	gh extension install dlvhdr/gh-dash --force
fi

# Configure tmux plugin and resurrect directories
mkdir -p "$HOME/.local/bin/tmux/plugins"
mkdir -p "$HOME/.local/state/tmux/resurrect"

# Install tmux tpm
if [[ ! -d "$HOME/.local/bin/tmux/plugins/tpm" ]]; then
	git clone https://github.com/tmux-plugins/tpm "$HOME/.local/bin/tmux/plugins/tpm"
fi

# Install tmux plugins declared in tmux.conf. A bare `tmux start-server` exits
# immediately when no sessions exist, so keep a temporary session alive for TPM.
if command -v tmux &>/dev/null; then
	typeset install_session="dotfiles-install-$$"
	tmux new-session -d -s "$install_session"
	tmux set-environment -g TMUX_PLUGIN_MANAGER_PATH "$HOME/.local/bin/tmux/plugins"
	if ! "$HOME/.local/bin/tmux/plugins/tpm/bin/install_plugins"; then
		tmux kill-session -t "$install_session"
		return 1
	fi
	tmux kill-session -t "$install_session"
fi

# phpactor
if ! command -v phpactor &>/dev/null; then
  echo "Prompting for password to install phpactor to /usr/local/bin..."
  sudo curl -sLo /usr/local/bin/phpactor https://github.com/phpactor/phpactor/releases/latest/download/phpactor.phar
  sudo chmod +x /usr/local/bin/phpactor
fi

# Rust
[[ -f "$HOME/.cargo/env" ]] && source "$HOME/.cargo/env"
[[ -d "$HOME/.cargo/bin" ]] && path=("$HOME/.cargo/bin" ${path:#$HOME/.cargo/bin})

if [[ ! -x "$HOME/.cargo/bin/rustup" || -L "$HOME/.cargo/bin/rustup" ]]; then
	curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
		sh -s -- -y --no-modify-path --default-toolchain stable
	[[ -f "$HOME/.cargo/env" ]] && source "$HOME/.cargo/env"
	[[ -d "$HOME/.cargo/bin" ]] && path=("$HOME/.cargo/bin" ${path:#$HOME/.cargo/bin})
fi

for rust_tool in rust-analyzer rustfmt cargo-fmt; do
	rust_tool_path="$HOME/.cargo/bin/$rust_tool"
	if [[ -L "$rust_tool_path" && "$(readlink "$rust_tool_path")" == /opt/homebrew/opt/rustup/bin/* ]]; then
		rm -f "$rust_tool_path"
	fi
done

if command -v rustup &>/dev/null; then
	repair_stable_rust() {
		echo "Repairing incomplete stable Rust toolchain..."
		rustup toolchain uninstall stable
		rustup toolchain install stable --profile default
	}

	typeset rustup_update_status=0
	rustup update stable || rustup_update_status=$?
	rustup default stable > /dev/null 2>&1
	if ! rustup which cargo &>/dev/null || ! rustup which rustc &>/dev/null; then
		repair_stable_rust
		rustup default stable > /dev/null 2>&1
	elif (( rustup_update_status )); then
		print -u2 "Rust stable toolchain update failed"
		return "$rustup_update_status"
	fi
	rustup component add rust-analyzer clippy rustfmt
	[[ -f "$HOME/.cargo/env" ]] && source "$HOME/.cargo/env"
fi

if command -v cargo &>/dev/null && cargo --version &>/dev/null; then
	# cmdy
	if ! command -v cmdy &>/dev/null; then
		cargo install cmdy
	fi

	# wrappy
	if ! command -v wrappy &>/dev/null; then
		cargo install wrappy
	fi

	# worktrunk
	cargo install --locked worktrunk

	# Laminar Terrace is macOS-only. Enable the pedal agent separately
	# with `laminar-terrace install` on machines that use it.
	if [[ "$OSTYPE" == darwin* ]] && ! command -v laminar-terrace &>/dev/null; then
		cargo install --locked --git https://github.com/markjaquith/laminar-terrace.git \
			--rev e721dfca81cbd2b5e28263c70307ab2a6b8f1ee0 || return $?
	fi
else
	print -u2 "Rust installation failed: cargo is unavailable"
	return 1
fi

# framecap
if ! command -v framecap &>/dev/null; then
	"${SCRIPT_DIR}/dotfiles-install-framecap.zsh"
fi

# Local env
mkdir -p ~/.local/bin
touch ~/.local/bin/env
