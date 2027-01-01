"""The virtual mouse against a real libeis server that offers what gamescope does, and a real X server with its properties."""
import ctypes as c, ctypes.util, os, select, shutil, signal, subprocess, sys, tempfile, threading, time, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import hand


class Unit(unittest.TestCase):
    def test_to_window(self):
        self.assertEqual(hand.to_window(.5, .25, (1280, 800), (1280, 800)), [640, 200])
        self.assertEqual(hand.to_window(.5, .25, (1280, 800), (640, 400)), [320, 100])
        # 16:9 has bars of 40 pixels above and below
        self.assertEqual([round(v) for v in hand.to_window(.5, .05, (1280, 800), (1920, 1080))], [960, 0])
        for y in (.04, .96):
            with self.assertRaises(hand.NoFocus):
                hand.to_window(.5, y, (1280, 800), (1920, 1080))


def available():
    try:
        c.CDLL("libei.so.1"), c.CDLL("libeis.so.1"), c.CDLL("libX11.so.6")
    except OSError:
        return False
    return bool(shutil.which("Xvfb"))


class Server(threading.Thread):
    """As in gamescope's InputEmulation.cpp."""

    def __init__(self, path):
        super().__init__(daemon=True)
        P, I, D = c.c_void_p, c.c_int, c.c_double
        self.e = hand.library("libeis.so.1", {
            "eis_new": (P, P), "eis_setup_backend_socket": (I, P, c.c_char_p), "eis_get_fd": (I, P), "eis_dispatch": (None, P),
            "eis_get_event": (P, P), "eis_event_get_type": (I, P), "eis_event_get_client": (P, P), "eis_event_get_seat": (P, P),
            "eis_event_unref": (P, P), "eis_client_connect": (None, P), "eis_client_new_seat": (P, P, c.c_char_p),
            "eis_seat_configure_capability": (None, P, I), "eis_seat_add": (None, P), "eis_seat_new_device": (P, P),
            "eis_device_configure_name": (None, P, c.c_char_p), "eis_device_configure_capability": (None, P, I),
            "eis_device_new_region": (P, P), "eis_region_set_size": (None, P, c.c_uint32, c.c_uint32),
            "eis_region_set_offset": (None, P, c.c_uint32, c.c_uint32), "eis_region_add": (None, P), "eis_device_add": (None, P),
            "eis_device_resume": (None, P), "eis_event_pointer_get_absolute_x": (D, P), "eis_event_pointer_get_absolute_y": (D, P),
            "eis_event_button_get_button": (c.c_uint32, P), "eis_event_button_get_is_press": (c.c_bool, P)})
        self.ctx, self.seen, self.done = self.e.eis_new(None), [], False
        assert self.e.eis_setup_backend_socket(self.ctx, path.encode()) == 0

    def run(self):
        e, fd = self.e, self.e.eis_get_fd(self.ctx)
        while not self.done:
            if not select.select([fd], [], [], .1)[0]:
                continue
            e.eis_dispatch(self.ctx)
            while ev := e.eis_get_event(self.ctx):
                kind = e.eis_event_get_type(ev)
                if kind == 1:  # client connects
                    client = e.eis_event_get_client(ev)
                    e.eis_client_connect(client)
                    seat = e.eis_client_new_seat(client, b"chair")
                    for cap in (1, 2, 4, 16, 32):
                        e.eis_seat_configure_capability(seat, cap)
                    e.eis_seat_add(seat)
                elif kind == 3:  # seat bind
                    device = e.eis_seat_new_device(e.eis_event_get_seat(ev))
                    e.eis_device_configure_name(device, b"Gamescope Virtual Input")
                    for cap in (1, 2, 4, 16, 32):
                        e.eis_device_configure_capability(device, cap)
                    region = e.eis_device_new_region(device)
                    e.eis_region_set_size(region, 2**31 - 1, 2**31 - 1)
                    e.eis_region_set_offset(region, 0, 0)
                    e.eis_region_add(region)
                    e.eis_device_add(device)
                    e.eis_device_resume(device)
                elif kind == 400:
                    self.seen.append((round(e.eis_event_pointer_get_absolute_x(ev)), round(e.eis_event_pointer_get_absolute_y(ev))))
                elif kind == 500:
                    self.seen.append((hex(e.eis_event_button_get_button(ev)), e.eis_event_button_get_is_press(ev)))
                e.eis_event_unref(ev)


@unittest.skipUnless(available(), "needs libei1, libeis1, libx11-6 and xvfb")
class Real(unittest.TestCase):
    GAME = 7

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        cls.server = Server(cls.dir + "/gamescope-0-ei")
        cls.server.start()
        out, into = os.pipe()
        cls.x = subprocess.Popen(["Xvfb", "-displayfd", str(into), "-screen", "0", "1280x800x24", "-nolisten", "tcp"],
                                 pass_fds=[into], stderr=subprocess.DEVNULL)
        os.close(into)
        cls.name = ":" + os.read(out, 20).decode().strip()
        os.close(out)
        cls.lib = hand.X().lib
        cls.display = c.c_void_p(cls.lib.XOpenDisplay(cls.name.encode()))
        cls.lib.XCreateSimpleWindow.restype = c.c_ulong
        cls.root = cls.lib.XDefaultRootWindow(cls.display)
        cls.window = cls.lib.XCreateSimpleWindow(cls.display, c.c_ulong(cls.root), 0, 0, 640, 400, 0, c.c_ulong(0), c.c_ulong(0))

    @classmethod
    def tearDownClass(cls):
        cls.server.done = True
        cls.server.join()
        cls.lib.XCloseDisplay(cls.display)
        cls.x.terminate(); cls.x.wait()
        shutil.rmtree(cls.dir)

    def focus(self, app=GAME, window=None, mouse=None):
        """gamescope's own way to write these, including the text in 32 bit items (Xlib takes longs)."""
        text = lambda s: [int.from_bytes(s.encode()[i:i + 4].ljust(4, b"\0"), "little") for i in range(0, len(s) + 1, 4)]
        for name, items in (("GAMESCOPE_FOCUSED_APP", [app]), ("GAMESCOPE_FOCUSED_WINDOW", [window or self.window]),
                            ("GAMESCOPE_FOCUS_DISPLAY", text(self.name)), ("GAMESCOPE_MOUSE_FOCUS_DISPLAY", text(mouse or self.name))):
            atom = self.lib.XInternAtom(self.display, name.encode(), 0)
            self.lib.XChangeProperty(self.display, c.c_ulong(self.root), c.c_ulong(atom), c.c_ulong(6), 32, 0,
                                     (c.c_ulong * len(items))(*items), len(items))
        self.lib.XSync(self.display, 0)
        self.server.seen.clear()

    def start(self, *at):
        return subprocess.Popen([sys.executable, "-I", ROOT + "/hand.py", str(self.GAME), "1280x800", *map(str, at)],
                                stdin=subprocess.PIPE, stderr=subprocess.PIPE, env={"DISPLAY": self.name, "XDG_RUNTIME_DIR": self.dir})

    def finish(self, proc):
        code = proc.wait(10)
        error = proc.stderr.read().decode()
        proc.stderr.close(); proc.stdin.close()
        time.sleep(.2)
        return code, error

    def test_tap(self):
        self.focus()
        self.assertEqual(self.finish(self.start(.5, .25)), (0, ""))
        self.assertEqual(self.server.seen, [(320, 100), ("0x110", True), ("0x110", False)])

    def test_drag(self):
        self.focus()
        self.assertEqual(self.finish(self.start(.5, .75, .25, .25)), (0, ""))
        seen = self.server.seen
        self.assertEqual((seen[:2], seen[-2:]), ([(320, 300), ("0x110", True)], [(160, 100), ("0x110", False)]))
        self.assertEqual(len(seen), 3 + hand.DRAG_STEPS)

    def test_lets_go_at_once(self):
        """Puts back what it drags, both when the player takes over and when it is told to end."""
        for stop in (lambda p: p.stdin.close(), lambda p: p.send_signal(signal.SIGTERM)):
            self.focus()
            proc = self.start(.5, .75, .25, .25)
            while len(self.server.seen) < 6:
                time.sleep(.005)
            stop(proc)
            self.assertEqual(self.finish(proc), (4, ""))
            self.assertEqual(self.server.seen[-2:], [(320, 300), ("0x110", False)])
            self.assertLess(len(self.server.seen), 3 + hand.DRAG_STEPS)

    def test_only_the_game(self):
        """Nothing is sent while a menu of Steam is in front, another game runs, or the window is gone."""
        for wrong in ({"app": 769}, {"mouse": ":99"}, {"window": 12345}):
            self.focus(**wrong)
            self.assertEqual(self.finish(self.start(.5, .5)), (3, ""))
            self.assertEqual(self.server.seen, [])


if __name__ == "__main__":
    unittest.main()
