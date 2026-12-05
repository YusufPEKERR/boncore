//go:build !windows

package api

import "syscall"

func getDiskUsage(path string) (totalBytes uint64, freeBytes uint64, usedBytes uint64) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return 0, 0, 0
	}
	totalBytes = stat.Blocks * uint64(stat.Bsize)
	freeBytes = stat.Bavail * uint64(stat.Bsize)
	if totalBytes >= freeBytes {
		usedBytes = totalBytes - freeBytes
	}
	return totalBytes, freeBytes, usedBytes
}
