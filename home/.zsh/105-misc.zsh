# Set the editor to Neovim, unless it doesn't exist, in which case use vim.
export EDITOR=nvim
if ! command -v nvim >/dev/null 2>&1; then
	export EDITOR=vim
fi

# Keychain secret helpers for macOS generic-password entries.
# `kc` reads a secret from Keychain; `kcs` writes or updates one.
kc() {
	if [[ "$1" == "-h" || "$1" == "--help" ]]; then
		echo "Usage: kc [--decode-hex] <service>"
		echo "Reads a generic-password secret from the macOS Keychain."
		return 0
	fi

	local decode_hex=0
	local service
	if [[ $# -eq 1 ]]; then
		service="$1"
	elif [[ $# -eq 2 && "$1" == "--decode-hex" ]]; then
		decode_hex=1
		service="$2"
	else
		echo "Usage: kc [--decode-hex] <service>"
		return 1
	fi

	if [[ "$decode_hex" == "0" ]]; then
		security find-generic-password -a "$USER" -s "$service" -w 2>/dev/null
		return
	fi

	local encoded hex
	encoded="$(security find-generic-password -a "$USER" -s "$service" -w 2>/dev/null)" || return 1
	hex="${encoded#0x}"
	if [[ -z "$hex" || ! "$hex" =~ '^[0-9A-Fa-f]+$' || $(( ${#hex} % 2 )) -ne 0 ]]; then
		print -u2 -- "kc: Keychain value is not valid hexadecimal output"
		return 1
	fi

	print -rn -- "$hex" | xxd -r -p
}

# Writes a generic-password secret to Keychain for this user account.
kcs() {
	if [[ "$1" == "-h" || "$1" == "--help" ]]; then
		echo "Usage: kcs <service> <secret>"
		echo "Writes or updates a generic-password secret in the macOS Keychain."
		return 0
	fi

	if [[ $# -ne 2 ]]; then
		echo "Usage: kcs <service> <secret>"
		return 1
	fi

	security add-generic-password -a "$USER" -s "$1" -w "$2" -U 2>/dev/null
}

alias kc=' kc'
alias kcs=' kcs'

# Emergency disk space recovery: empties regenerable developer/app caches.
freespace() {
	emulate -L zsh
	setopt extended_glob null_glob

	local dry_run=0 assume_yes=0 include_trash=0 arg
	for arg in "$@"; do
		case "$arg" in
			-n|--dry-run) dry_run=1 ;;
			-y|--yes) assume_yes=1 ;;
			--trash) include_trash=1 ;;
			-h|--help)
				echo "Usage: freespace [-n|--dry-run] [-y|--yes] [--trash]"
				echo "Empties regenerable cache directories to recover disk space."
				echo "  -n, --dry-run  List what would be emptied"
				echo "  -y, --yes      Skip confirmation"
				echo "  --trash        Also empty ~/.Trash"
				return 0
				;;
			*)
				print -u2 -- "freespace: unknown option: $arg"
				return 1
				;;
		esac
	done

	local -a candidates=(
		# Package managers / language toolchains
		~/Library/Caches/Homebrew
		~/Library/Caches/pip
		~/Library/Caches/pnpm
		~/Library/Caches/Yarn
		~/Library/Caches/bun
		~/Library/Caches/go-build
		~/Library/Caches/node-gyp
		~/Library/Caches/mise
		~/Library/Caches/hk
		~/.npm/_cacache
		~/.npm/_npx
		~/.bun/install/cache
		~/.yarn/berry/cache
		~/Library/pnpm/store
		~/.cargo/registry/cache
		~/.rustup/downloads
		~/.rustup/tmp
		~/.local/share/mise/downloads
		~/go/pkg/mod
		~/.m2/repository
		~/.cache/uv
		~/.cache/pip
		~/.cache/node
		~/.cache/gem
		~/.cache/zig
		~/.cache/pre-commit
		~/.cache/rubocop_cache
		~/.cache/sorbet
		# Browser automation binaries (re-downloaded on demand)
		~/Library/Caches/ms-playwright
		~/Library/Caches/ms-playwright-mcp
		~/Library/Caches/org.webkit.Playwright
		~/.cache/puppeteer
		~/.cache/selenium
		# Apps
		~/Library/Caches/JetBrains
		~/Library/Caches/Google
		~/Library/Caches/Firefox
		~/Library/Caches/Zed
		~/Library/Caches/*.ShipIt
		~/Library/Caches/*-updater
		# Xcode
		~/Library/Developer/Xcode/DerivedData
		~/Library/Developer/CoreSimulator/Caches
		# Logs
		~/Library/Logs
	)
	(( include_trash )) && candidates+=(~/.Trash)

	local -a targets=()
	local d
	for d in $candidates; do
		[[ -d "$d" && ! -L "$d" ]] && targets+=("$d")
	done

	if (( ${#targets} == 0 )); then
		echo "freespace: nothing to clean"
		return 0
	fi

	df -h ~ | tail -1 | awk '{print "Free before: " $4}'
	echo "Will empty:"
	printf '  %s\n' "${targets[@]/#$HOME/~}"

	(( dry_run )) && return 0

	if (( ! assume_yes )); then
		local reply
		read -q "reply?Proceed? [y/N] " || { echo; return 1 }
		echo
	fi

	for d in $targets; do
		# Go module cache files are read-only.
		[[ "$d" == ~/go/pkg/mod ]] && chmod -R u+w -- "$d" 2>/dev/null
		print -r -- "Emptying ${d/#$HOME/~}"
		rm -rf -- "$d"/*(D) 2>/dev/null
	done

	df -h ~ | tail -1 | awk '{print "Free after:  " $4}'
}
