# Rex runs commands in non-interactive login shells. macOS path_helper puts
# /usr/local/bin ahead of mise, and these shells skip .zshrc.
if [[ ! -o interactive && -x "$HOME/.local/share/mise/installs/neovim/latest/bin/nvim" ]]; then
	path=("$HOME/.local/share/mise/installs/neovim/latest/bin" ${path:#$HOME/.local/share/mise/installs/neovim/latest/bin})
fi
