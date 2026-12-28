// A small native controller keeps the loopback-only server alive until the user
// exits. The EXE contains the entire release, with no installer or updater.
package main

import (
	"context"
	"net"
	"net/http"
	"os"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

const title = "Nest Studio CAD · 本机版"
const className = "NestStudioCAD.Portable.Win64.5178"
const (
	wmCommand        = 0x111
	wmReopen         = 0x8001
	wmClose          = 0x10
	wmDestroy        = 2
	wmCtlColorStatic = 0x138
	wmSetFont        = 0x30
	openID           = 101
	stopID           = 102
)

// Load the Windows system libraries by their absolute names.
var kernel = syscall.NewLazyDLL("kernel32.dll")

func systemDLL(name string) *syscall.LazyDLL {
	var buf [1024]uint16
	n, _, _ := kernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		os.Exit(1)
	}
	return syscall.NewLazyDLL(syscall.UTF16ToString(buf[:n]) + "\\" + name)
}

var (
	user                        = systemDLL("user32.dll")
	gdi                         = systemDLL("gdi32.dll")
	shell                       = systemDLL("shell32.dll")
	messageBox                  = user.NewProc("MessageBoxW")
	show                        = user.NewProc("ShowWindow")
	setFocus                    = user.NewProc("SetForegroundWindow")
	send                        = user.NewProc("SendMessageW")
	post                        = user.NewProc("PostMessageW")
	createWindow                = user.NewProc("CreateWindowExW")
	defaultMessage              = user.NewProc("DefWindowProcW")
	setColor                    = gdi.NewProc("SetTextColor")
	setBackground               = gdi.NewProc("SetBkMode")
	staticBrush, _, _           = gdi.NewProc("GetStockObject").Call(0)
	headline, subline, urlLabel uintptr
	browserEnabled              = true
)

func u(s string) *uint16 {
	v, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		panic(err)
	}
	return v
}
func notice(hwnd uintptr, s string) {
	messageBox.Call(hwnd, uintptr(unsafe.Pointer(u(s))), uintptr(unsafe.Pointer(u(title))), 0x30)
}
func openWorktable(hwnd uintptr) {
	if !browserEnabled {
		return
	}
	r, _, _ := shell.NewProc("ShellExecuteW").Call(hwnd, uintptr(unsafe.Pointer(u("open"))), uintptr(unsafe.Pointer(u(startURL))), 0, 0, 1)
	if r <= 32 {
		notice(hwnd, "请在浏览器中打开以下本机地址。\r\n"+startURL)
	}
}

type windowClass struct {
	Size, Style                        uint32
	Proc                               uintptr
	ClassExtra, WindowExtra            int32
	Instance, Icon, Cursor, Background uintptr
	Menu, Name                         *uint16
	SmallIcon                          uintptr
}
type message struct {
	Window  uintptr
	Code    uint32
	W, L    uintptr
	Time    uint32
	X, Y    int32
	Private uint32
}

func handle(h uintptr, code uint32, w, l uintptr) uintptr {
	switch code {
	case wmReopen:
		show.Call(h, 9)
		setFocus.Call(h)
		if w == 1 {
			openWorktable(h)
		}
		return 0
	case wmCommand:
		switch w & 0xffff {
		case openID, 1:
			openWorktable(h)
		case stopID:
			post.Call(h, wmClose, 0, 0)
		}
		return 0
	case wmCtlColorStatic:
		color := uintptr(0x664d34)
		if l == headline {
			color = 0x733915
		}
		if l == subline {
			color = 0x566f0b
		}
		if l == urlLabel {
			color = 0x9a5421
		}
		setColor.Call(w, color)
		setBackground.Call(w, 1)
		return staticBrush
	case wmClose:
		user.NewProc("DestroyWindow").Call(h)
		return 0
	case wmDestroy:
		user.NewProc("PostQuitMessage").Call(0)
		return 0
	}
	r, _, _ := defaultMessage.Call(h, uintptr(code), w, l)
	return r
}

func reopenExisting() bool {
	h, _, _ := user.NewProc("FindWindowW").Call(uintptr(unsafe.Pointer(u(className))), 0)
	if h == 0 {
		return false
	}
	flag := uintptr(0)
	if browserEnabled {
		flag = 1
	}
	ok, _, _ := post.Call(h, wmReopen, flag, 0)
	return ok != 0
}
func controller() uintptr {
	inst, _, _ := kernel.NewProc("GetModuleHandleW").Call(0)
	cursor, _, _ := user.NewProc("LoadCursorW").Call(0, 32512)
	dpi := uintptr(96)
	if p := user.NewProc("GetDpiForSystem"); p.Find() == nil {
		dpi, _, _ = p.Call()
	}
	px := func(i int) uintptr { return uintptr((i*int(dpi) + 48) / 96) }
	icon := func(n int) uintptr {
		h, _, _ := user.NewProc("LoadImageW").Call(inst, 1, 1, px(n), px(n), 0x8000)
		return h
	}
	wc := windowClass{Proc: syscall.NewCallback(handle), Instance: inst, Name: u(className), Cursor: cursor,
		Icon: icon(32), SmallIcon: icon(16), Background: staticBrush}
	wc.Size = uint32(unsafe.Sizeof(wc))
	id, _, _ := user.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc)))
	if id == 0 {
		return 0
	}
	const style = 0x00ca0000 // caption, system menu, minimize
	rect := [4]int32{0, 0, int32(px(452)), int32(px(210))}
	user.NewProc("AdjustWindowRectEx").Call(uintptr(unsafe.Pointer(&rect[0])), style, 0, 0)
	width, height := uintptr(rect[2]-rect[0]), uintptr(rect[3]-rect[1])
	metric := user.NewProc("GetSystemMetrics")
	sw, _, _ := metric.Call(0)
	sh, _, _ := metric.Call(1)
	x, y := uintptr(0), uintptr(0)
	if sw > width {
		x = (sw - width) / 2
	}
	if sh > height {
		y = (sh - height) / 2
	}
	hwnd, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wc.Name)), uintptr(unsafe.Pointer(u(title))), style, x, y, width, height, 0, 0, inst, 0)
	if hwnd == 0 {
		return 0
	}
	font := func(sz int, bold uintptr) uintptr {
		f, _, _ := gdi.NewProc("CreateFontW").Call(0-px(sz), 0, 0, 0, bold, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(u("Microsoft YaHei UI"))))
		return f
	}
	normal := font(14, 400)
	control := func(kind, label string, x, y, w, h int, id, extra, face uintptr) uintptr {
		win, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(u(kind))), uintptr(unsafe.Pointer(u(label))), 0x50000000|extra,
			px(x), px(y), px(w), px(h), hwnd, id, inst, 0)
		send.Call(win, wmSetFont, face, 1)
		return win
	}
	logo := control("STATIC", "", 25, 22, 44, 44, 0, 3, 0)
	send.Call(logo, 0x170, icon(44), 0)
	headline = control("STATIC", "Nest Studio CAD", 82, 18, 340, 32, 0, 0, font(23, 600))
	subline = control("STATIC", "本机版正在运行", 83, 52, 324, 24, 0, 0, normal)
	urlLabel = control("STATIC", startURL, 26, 89, 402, 24, 0, 0, font(16, 500))
	control("STATIC", "使用时请保留此窗口。退出前，请先保存浏览器中的项目。", 26, 117, 416, 24, 0, 0, normal)
	open := control("BUTTON", "打开工作台", 157, 160, 133, 33, openID, 0x10001, normal)
	control("BUTTON", "退出本机版", 301, 160, 125, 33, stopID, 0x10000, normal)
	user.NewProc("SetFocus").Call(open)
	return hwnd
}
func main() {
	runtime.LockOSThread()
	verify := len(os.Args) == 2 && os.Args[1] == "--verify"
	browserEnabled = !(len(os.Args) == 2 && os.Args[1] == "--no-open")
	if !verify && reopenExisting() {
		return
	}
	pages, err := unpack()
	if verify {
		if err != nil {
			os.Exit(1)
		}
		return
	}
	if err != nil {
		notice(0, "本机版文件不完整。请从 Nest Studio CAD 项目主页重新下载。")
		return
	}
	lc := net.ListenConfig{Control: func(network, addr string, c syscall.RawConn) error {
		var sockErr error
		err := c.Control(func(fd uintptr) {
			const exclusiveAddrUse = -5
			sockErr = syscall.SetsockoptInt(syscall.Handle(fd), syscall.SOL_SOCKET, exclusiveAddrUse, 1)
		})
		if err != nil {
			return err
		}
		return sockErr
	}}
	listener, err := lc.Listen(context.Background(), "tcp4", address)
	if err != nil {
		for i := 0; i < 10; i++ {
			if reopenExisting() {
				return
			}
			time.Sleep(100 * time.Millisecond)
		}
		notice(0, "本机端口 5178 不可用。请先退出占用此端口的程序，再打开本机版。")
		return
	}
	defer listener.Close()
	h := controller()
	if h == 0 {
		notice(0, "无法打开本机版窗口。请重新启动。")
		return
	}
	server := &http.Server{Handler: pages, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second,
		WriteTimeout: 60 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10}
	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			notice(h, "本机服务已停止。请重新启动本机版。")
			post.Call(h, wmClose, 0, 0)
		}
	}()
	show.Call(h, 1)
	user.NewProc("UpdateWindow").Call(h)
	openWorktable(h)
	var msg message
	get := user.NewProc("GetMessageW")
	translate := user.NewProc("TranslateMessage")
	dispatch := user.NewProc("DispatchMessageW")
	dialog := user.NewProc("IsDialogMessageW")
	for {
		ok, _, _ := get.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(ok) <= 0 {
			break
		}
		if done, _, _ := dialog.Call(h, uintptr(unsafe.Pointer(&msg))); done == 0 {
			translate.Call(uintptr(unsafe.Pointer(&msg)))
			dispatch.Call(uintptr(unsafe.Pointer(&msg)))
		}
	}
	server.Close()
}
