//go:build windows

package api

import (
	"syscall"
	"unsafe"
)

func getDiskUsage(path string) (totalBytes uint64, freeBytes uint64, usedBytes uint64) {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	getDiskFreeSpaceEx := kernel32.NewProc("GetDiskFreeSpaceExW")
	pathPtr, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return 0, 0, 0
	}
	var freeAvail, total, totalFree uint64
	r1, _, _ := getDiskFreeSpaceEx.Call(
		uintptr(unsafe.Pointer(pathPtr)),
		uintptr(unsafe.Pointer(&freeAvail)),
		uintptr(unsafe.Pointer(&total)),
		uintptr(unsafe.Pointer(&totalFree)),
	)
	if r1 == 0 {
		return 0, 0, 0
	}
	if total >= freeAvail {
		usedBytes = total - freeAvail
	}
	return total, freeAvail, usedBytes
}
