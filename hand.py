"""One click or drag in the running game, through the virtual mouse that gamescope offers.

Run by main.py with the system's Python, in a process of its own: it loads system libraries, which must not meet
those that Decky brings along. It can do nothing else. Arguments: app id, then x y, and for a drag x y again, as
fractions of the screen. Anything on stdin, or its end, makes it let go at once.
Exit codes: 0 done, 3 not done because the game does not have the focus, 4 the player took over, others: it does not work here.
"""
import contextlib
import ctypes as c
import os
import select
import signal
import sys
import time

LEFT = 0x110  # BTN_LEFT
CONNECT, DISCONNECT, SEAT_ADDED, DEVICE_ADDED, DEVICE_RESUMED = 1, 2, 3, 5, 8  # enum ei_event_type
ABSOLUTE, BUTTON = 1 << 1, 1 << 5  # enum ei_device_capability
SETTLE, HOLD = 0.08, 0.06  # seconds; many games only notice a hover or a press that lasts some frames
DRAG_STEPS, DRAG_STEP = 15, 0.02


class NoFocus(Exception):
    pass


class TakenOver(Exception):
    pass


def library(name, functions):
    lib = c.CDLL(name)
    for function, (result, *arguments) in functions.items():
        f = getattr(lib, function)
        f.restype, f.argtypes = result, arguments
    return lib


P, I, U, D = c.c_void_p, c.c_int, c.c_uint, c.c_double


class X:
    """What gamescope tells about the window that gets the input."""

    def __init__(self):
        self.lib = library("libX11.so.6", {
            "XOpenDisplay": (P, c.c_char_p), "XCloseDisplay": (I, P), "XDefaultRootWindow": (c.c_ulong, P),
            "XInternAtom": (c.c_ulong, P, c.c_char_p, I), "XFree": (I, P),
            "XGetWindowProperty": (I, P, c.c_ulong, c.c_ulong, c.c_long, c.c_long, I, c.c_ulong, P, P, P, P, P),
            "XGetGeometry": (I, P, c.c_ulong, P, P, P, P, P, P, P),
        })
        # by default a window that is gone would end the process
        self.ignore = c.CFUNCTYPE(I, P, P)(lambda *_: 0)
        self.lib.XSetErrorHandler.argtypes = (type(self.ignore),)
        self.lib.XSetErrorHandler(self.ignore)

    @contextlib.contextmanager
    def display(self, name):
        display = self.lib.XOpenDisplay(name.encode())
        if not display:
            raise OSError(f"no display {name}")
        try:
            yield display
        finally:
            self.lib.XCloseDisplay(display)

    def prop(self, display, name):
        """The raw 32 bit items of a property of the root window."""
        kind, size, count, rest, data = c.c_ulong(), I(), c.c_ulong(), c.c_ulong(), P()
        atom = self.lib.XInternAtom(display, name.encode(), 1)
        if not atom:
            return []
        self.lib.XGetWindowProperty(display, self.lib.XDefaultRootWindow(display), atom, 0, 64, 0, 0, c.byref(kind),
                                    c.byref(size), c.byref(count), c.byref(rest), c.byref(data))
        if not data.value:
            return []
        try:
            # Xlib hands out items of 32 bits as longs
            return [v & 0xFFFFFFFF for v in c.cast(data, c.POINTER(c.c_ulong))[:count.value]] if size.value == 32 else []
        finally:
            self.lib.XFree(data)

    def text(self, display, name):
        """gamescope writes names of displays as a string in 32 bit items."""
        return b"".join(v.to_bytes(4, "little") for v in self.prop(display, name)).split(b"\0")[0].decode(errors="replace")

    def size(self, display, window):
        x, y, width, height, other = I(), I(), U(), U(), c.c_ulong()
        if not self.lib.XGetGeometry(display, window, c.byref(other), c.byref(x), c.byref(y), c.byref(width), c.byref(height),
                                     c.byref(U()), c.byref(U())):
            raise NoFocus
        return width.value, height.value

    def game_window(self, app):
        """Size of the game's window, if it is the one that the mouse reaches right now."""
        with self.display(os.environ.get("DISPLAY") or ":0") as root:
            apps, windows = self.prop(root, "GAMESCOPE_FOCUSED_APP"), self.prop(root, "GAMESCOPE_FOCUSED_WINDOW")
            name = self.text(root, "GAMESCOPE_MOUSE_FOCUS_DISPLAY")
            if apps != [app] or not windows or not name or name != self.text(root, "GAMESCOPE_FOCUS_DISPLAY"):
                raise NoFocus  # a menu of Steam, or another program
        with self.display(name) as display:
            return self.size(display, windows[0])


def to_window(x, y, screen, window):
    """From a fraction of the screen to a pixel of the window, which gamescope scales to fit and puts in the middle."""
    scale = min(screen[0] / window[0], screen[1] / window[1])
    at = [(f * s - (s - w * scale) / 2) / scale for f, s, w in zip((x, y), screen, window)]
    if not all(0 <= a < w for a, w in zip(at, window)):
        raise NoFocus  # on the black bar beside the game
    return at


class Mouse:
    def __init__(self, socket, stop):
        """`stop` is a file descriptor: once it can be read, the player has taken over."""
        self.stop, self.device, self.down = stop, None, False
        self.ei = library("libei.so.1", {
            "ei_new_sender": (P, P), "ei_configure_name": (None, P, c.c_char_p), "ei_setup_backend_socket": (I, P, c.c_char_p),
            "ei_get_fd": (I, P), "ei_dispatch": (None, P), "ei_get_event": (P, P), "ei_event_get_type": (I, P),
            "ei_event_get_seat": (P, P), "ei_event_get_device": (P, P), "ei_event_unref": (P, P), "ei_now": (c.c_uint64, P),
            "ei_device_ref": (P, P), "ei_device_has_capability": (c.c_bool, P, I),
            "ei_device_start_emulating": (None, P, c.c_uint32), "ei_device_stop_emulating": (None, P),
            "ei_device_pointer_motion_absolute": (None, P, D, D), "ei_device_button_button": (None, P, c.c_uint32, c.c_bool),
            "ei_device_frame": (None, P, c.c_uint64), "ei_unref": (P, P),
        })
        self.ctx = self.ei.ei_new_sender(None)
        self.ei.ei_configure_name(self.ctx, b"Skydeck")
        if self.ei.ei_setup_backend_socket(self.ctx, socket.encode()):
            raise OSError("gamescope offers no virtual mouse")
        fd, deadline = self.ei.ei_get_fd(self.ctx), time.monotonic() + 3
        while not self.device:
            if not select.select([fd], [], [], max(deadline - time.monotonic(), 0))[0]:
                raise OSError("gamescope's virtual mouse does not answer")
            self.ei.ei_dispatch(self.ctx)
            while event := self.ei.ei_get_event(self.ctx):
                self._on(event, self.ei.ei_event_get_type(event))
                self.ei.ei_event_unref(event)
        self.ei.ei_device_start_emulating(self.device, 1)

    def _on(self, event, kind):
        if kind == DISCONNECT:
            raise OSError("gamescope refused the virtual mouse")
        if kind == SEAT_ADDED:
            self.ei.ei_seat_bind_capabilities(P(self.ei.ei_event_get_seat(event)), I(ABSOLUTE), I(BUTTON), P(None))
        if kind == DEVICE_RESUMED:
            device = self.ei.ei_event_get_device(event)
            if all(self.ei.ei_device_has_capability(device, cap) for cap in (ABSOLUTE, BUTTON)):
                self.device = self.ei.ei_device_ref(device)

    def wait(self, seconds):
        if select.select([self.stop], [], [], seconds)[0]:
            raise TakenOver

    def _send(self):
        self.ei.ei_device_frame(self.device, self.ei.ei_now(self.ctx))
        self.ei.ei_dispatch(self.ctx)

    def move(self, x, y):
        self.ei.ei_device_pointer_motion_absolute(self.device, x, y)
        self._send()

    def press(self, down):
        self.down = down
        self.ei.ei_device_button_button(self.device, LEFT, down)
        self._send()

    def act(self, start, end=None):
        try:
            self.wait(0)
            self.move(*start)
            self.wait(SETTLE)
            self.press(True)
            self.wait(HOLD)
            if end:
                for i in range(1, DRAG_STEPS + 1):
                    self.move(*(a + (b - a) * i / DRAG_STEPS for a, b in zip(start, end)))
                    self.wait(DRAG_STEP)
                self.wait(SETTLE)
        except TakenOver:
            if self.down and end:
                self.move(*start)  # put it back instead of dropping it just anywhere
            raise
        finally:
            if self.down:  # whatever happens, never leave it pressed
                self.press(False)
            self.ei.ei_device_stop_emulating(self.device)
            self.ei.ei_dispatch(self.ctx)
            self.ei.ei_unref(self.ctx)


def main(app, screen, *at):
    def stop(*_):
        raise TakenOver
    signal.signal(signal.SIGTERM, stop)
    screen = tuple(map(int, screen.split("x")))
    window = X().game_window(int(app))
    points = [to_window(float(x), float(y), screen, window) for x, y in zip(at[::2], at[1::2])]
    Mouse(os.environ.get("LIBEI_SOCKET") or "gamescope-0-ei", sys.stdin.fileno()).act(*points)


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except NoFocus:
        sys.exit(3)
    except TakenOver:
        sys.exit(4)
    except (OSError, AttributeError) as e:  # AttributeError: a library without one of these functions
        sys.exit(str(e))
