# Keep interactive work responsive during expensive commands.
function chill() {
	/usr/sbin/taskpolicy -c utility -d passive /usr/bin/nice -n 5 "$@"
}

# Defer non-urgent work to other workloads.
function idle() {
	/usr/sbin/taskpolicy -b -c maintenance -d throttle /usr/bin/nice -n 19 "$@"
}
