# Don’t make my computer slow.
function chill() {
	/usr/sbin/taskpolicy -c utility -d passive /usr/bin/nice -n 5 "$@"
}

# Run this whenever my computer has a spare moment.
function idle() {
	/usr/sbin/taskpolicy -b -c maintenance -d throttle /usr/bin/nice -n 19 "$@"
}
