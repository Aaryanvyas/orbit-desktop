using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

internal sealed class Indicator : Form {
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams {
        get { var p = base.CreateParams; p.ExStyle |= 0x08000000; return p; }
    }
    internal readonly Label Status = new Label {
        Text = "Orbit Drive   /   Screen on", Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleCenter, UseMnemonic = false
    };
    internal Indicator() {
        TopMost = true;
        ShowInTaskbar = false;
        FormBorderStyle = FormBorderStyle.None;
        BackColor = Color.DarkSlateGray;
        ForeColor = Color.White;
        StartPosition = FormStartPosition.Manual;
        Bounds = new Rectangle(Screen.PrimaryScreen.WorkingArea.Right - 430, 8, 420, 92);
        Controls.Add(Status);
    }
}

internal static partial class Drive {
    [DllImport("user32")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32")] static extern IntPtr GetThreadDesktop(uint thread);
    [DllImport("kernel32")] static extern uint GetCurrentThreadId();
    [DllImport("user32", CharSet = CharSet.Unicode)]
    static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder name, int bytes, out int needed);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32")] static extern bool ShowWindow(IntPtr handle, int command);
    static IntPtr indicatorHandle;
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr window, uint relation);
    [DllImport("user32")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32")] static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static Indicator indicator;
    static IntPtr window;
    static int pid;
    static string app;
    static string requestedApp;
    static bool preview;

    static void Require(bool ok) {
        if (!ok) throw new InvalidOperationException();
    }
    static bool DefaultDesktop(IntPtr handle) {
        int needed;
        var name = new StringBuilder(128);
        return handle != IntPtr.Zero && GetUserObjectInformation(handle, 2, name, 256, out needed)
            && String.Equals(name.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
    }
    static void Desktop() {
        IntPtr input = OpenInputDesktop(0, false, 1);
        try { Require(DefaultDesktop(input) && DefaultDesktop(GetThreadDesktop(GetCurrentThreadId()))); }
        finally { if (input != IntPtr.Zero) CloseDesktop(input); }
    }
    static string Identify(int id) {
        using (var process = Process.GetProcessById(id)) {
            string path = process.MainModule.FileName;
            string store = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "WindowsApps");
            foreach (var pair in new [] {
                new [] { "Notepad", "WindowsNotepad", "Notepad.exe" },
                new [] { "Paint", "Paint", "mspaint.exe" },
                new [] { "Calculator", "WindowsCalculator", "CalculatorApp.exe" }
            }) {
                if (String.Equals(path, Path.Combine(Environment.SystemDirectory, pair[2]), StringComparison.OrdinalIgnoreCase)
                    || Regex.IsMatch(path, "^" + Regex.Escape(store) + @"\\Microsoft\." + pair[1]
                        + @"_[^\\]+_8wekyb3d8bbwe\\(?:[^\\]+\\)?" + Regex.Escape(pair[2]) + "$", RegexOptions.IgnoreCase))
                    return pair[0];
            }
        }
        throw new InvalidOperationException();
    }
    static void CheckWindow() {
        Require(!paused && IsWindowVisible(indicatorHandle));
        Desktop();
        uint affinity;
        int current;
        Require(window != IntPtr.Zero && window == GetForegroundWindow()
            && GetWindowThreadProcessId(window, out current) != 0 && current == pid
            && GetWindow(window, 4) == IntPtr.Zero && Identify(current) == app
            && GetWindowDisplayAffinity(window, out affinity) && affinity == 0);
    }

    internal sealed class Target {
        public string kind, label;
        public int x, y, width, height;
        public bool focused;
        internal string identity;
        internal Point Center { get { return new Point(x + width / 2, y + height / 2); } }
    }
    static readonly HashSet<string> Labels = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine",
        "Plus","Minus","Multiply by","Divide by","Equals","Clear","Clear entry","Backspace",
        "Decimal separator","Percent","Square","Square root","Negate","History","Memory",
        "Zoom in","Zoom out","Brushes","Eraser","Pencil","Fill","Text","Undo","Redo",
        "Find","Next","Previous","Select all","New tab","Delete","Send","Pay","Sign in"
    };
    static void Visit(AutomationElement e, List<Target> items, int depth, ref int count) {
        Require(++count <= 600 && depth <= 32 && !e.Current.IsPassword);
        var type = e.Current.ControlType;
        Require(type != ControlType.Window || depth == 0);
        if (e.Current.IsOffscreen) return;
        bool editor = type == ControlType.Document || type == ControlType.Edit;
        bool button = type == ControlType.Button;
        if (editor || button) {
            if (!e.Current.IsEnabled || e.Current.ProcessId != pid) return;
            // Never read edit names, values, document text, titles, help text or selection.
            string label = button ? e.Current.Name : "Document";
            if (button && !Labels.Contains(label)) return;
            if (editor && (app != "Notepad" || !Regex.IsMatch(e.Current.ClassName, "^(RichEditD2DPT|RichEditD2D|Edit)$"))) return;
            var r = e.Current.BoundingRectangle;
            if (r.IsEmpty || r.Width < 6 || r.Height < 6 || r.Width > 16384 || r.Height > 16384) return;
            var target = new Target { kind = button ? "button" : "editor", label = label,
                x = (int)r.X, y = (int)r.Y, width = (int)r.Width, height = (int)r.Height,
                focused = e.Current.HasKeyboardFocus, identity = String.Join(",", e.GetRuntimeId()) };
            if (GetAncestor(WindowFromPoint(target.Center), 2) == window) items.Add(target);
            return;
        }
        if (type == ControlType.Text || type == ControlType.Image) return;
        var walker = TreeWalker.ControlViewWalker;
        for (var child = walker.GetFirstChild(e); child != null; child = walker.GetNextSibling(child))
            Visit(child, items, depth + 1, ref count);
    }
    static List<Target> Inspect() {
        CheckWindow();
        var items = new List<Target>();
        int count = 0;
        Visit(AutomationElement.FromHandle(window), items, 0, ref count);
        Require(items.Count > 0 && items.Count <= 100);
        CheckWindow();
        return items;
    }
    static string Fingerprint(List<Target> items) {
        var result = new StringBuilder(Json.Serialize(items));
        foreach (var item in items) result.Append('|').Append(item.identity);
        return result.ToString();
    }
    static Bitmap Sample(Target t) {
        // Read only a small, central patch inside a verified button. A modal,
        // tooltip or unrelated window covering it invalidates the reading.
        int w = Math.Min(96, t.width - 4), h = Math.Min(64, t.height - 4);
        int x = t.Center.X - w / 2, y = t.Center.Y - h / 2;
        foreach (var p in new [] { t.Center, new Point(x,y), new Point(x+w-1,y),
                                   new Point(x,y+h-1), new Point(x+w-1,y+h-1) })
            Require(GetAncestor(WindowFromPoint(p), 2) == window);
        var hit = AutomationElement.FromPoint(new System.Windows.Point(t.Center.X, t.Center.Y));
        Require(!hit.Current.IsPassword && hit.Current.ProcessId == pid
            && String.Join(",", hit.GetRuntimeId()) == t.identity);
        using (var patch = new Bitmap(w, h))
        using (var capture = Graphics.FromImage(patch)) {
            CheckWindow();
            capture.CopyFromScreen(x, y, 0, 0, patch.Size);
            CheckWindow();
            return new Bitmap(patch, Math.Min(4, w / 2), Math.Min(4, h / 2));
        }
    }
    static string Frame(List<Target> items, Rectangle bounds, Func<Target, Bitmap> sampleButton) {
        double scale = Math.Min(0.5, 800.0 / Math.Max(bounds.Width, bounds.Height));
        using (var frame = new Bitmap((int)(bounds.Width * scale), (int)(bounds.Height * scale)))
        using (var g = Graphics.FromImage(frame))
        using (var stream = new MemoryStream()) {
            g.Clear(Color.Black);
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit;
            for (int i = 0; i < items.Count; i++) {
                var t = items[i];
                var box = new Rectangle(t.x, t.y, t.width, t.height);
                if (!bounds.Contains(box)) continue;
                var rect = new RectangleF((float)((t.x - bounds.X) * scale), (float)((t.y - bounds.Y) * scale),
                    (float)(t.width * scale), (float)(t.height * scale));
                // The only source pixels in the overview are at most 4x4 binary
                // brightness samples per known button. Never sample editor content.
                if (t.kind == "button") {
                    using (var sample = sampleButton(t)) {
                        Require(sample.Width <= 4 && sample.Height <= 4);
                        for (int y = 0; y < sample.Height; y++)
                            for (int x = 0; x < sample.Width; x++)
                                sample.SetPixel(x, y, sample.GetPixel(x, y).GetBrightness() > .5 ? Color.Gray : Color.DimGray);
                        g.DrawImage(sample, rect);
                    }
                } else g.FillRectangle(Brushes.DarkSlateGray, rect);
                g.DrawString((i + 1).ToString(), SystemFonts.DefaultFont, Brushes.White, rect);
            }
            frame.Save(stream, ImageFormat.Png);
            return Convert.ToBase64String(stream.ToArray());
        }
    }
    static string snapshot;
    static void ReadScreen(bool image) {
        if (window == IntPtr.Zero) {
            Desktop();
            window = GetForegroundWindow();
            Require(GetWindowThreadProcessId(window, out pid) != 0);
            app = Identify(pid);
            Require(app == requestedApp);
        }
        var items = Inspect();
        string before = Fingerprint(items);
        string png = image ? Frame(items, Screen.FromHandle(window).Bounds, Sample) : "";
        Require(before == Fingerprint(Inspect()) && !paused);
        snapshot = before;
        Emit(new { app, items, png });
    }
    static void Emit(object message) {
        lock (Json) { Console.WriteLine(Json.Serialize(message)); Console.Out.Flush(); }
    }
    static void Work() {
        try {
            for (string line; (line = Console.ReadLine()) != null;) {
                Require(!paused);
                if (line == "read" || line == "read-image") ReadScreen(line == "read-image");
                else { Require(!preview); Execute(line); }
            }
        } catch {
            if (paused) Thread.Sleep(1100);
            else Emit(new { error = true });
        }
        finally { Environment.Exit(0); }
    }
    [STAThread]
    static void Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--talk") { Talk(); return; }
            Require(args.Length == 3 && args[0] == "--session" && Console.IsInputRedirected
                && (args[2] == "preview" || args[2] == "input"));
            requestedApp = args[1];
            preview = args[2] == "preview";
            Require(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator));
            Desktop();
            Require(SetProcessDpiAwarenessContext(new IntPtr(-4)));
            indicator = new Indicator();
            indicator.Status.Text = "Orbit Drive   /   Screen on   /   " + requestedApp
                + (preview ? "   /   Dry-run" : "") + "\nMove to pause   /   Esc twice to stop";
            var watch = new System.Windows.Forms.Timer { Interval = 150 };
            watch.Tick += delegate {
                if (paused) return;
                try {
                    Desktop();
                    Require(indicator.Visible && indicator.WindowState != FormWindowState.Minimized
                        && (window == IntPtr.Zero || window == GetForegroundWindow()));
                } catch { Interrupt(false); }
            };
            indicator.Shown += delegate {
                indicatorHandle = indicator.Handle;
                if (!IsWindowVisible(indicatorHandle)) ShowWindow(indicatorHandle, 4);
                if (!IsWindowVisible(indicatorHandle)) { indicator.Close(); return; }
                indicator.Refresh();
                Listen();
                watch.Start();
                new Thread(Work) { IsBackground = true }.Start();
            };
            Application.Run(indicator);
            watch.Dispose();
            StopListening();
        } catch { Environment.Exit(1); }
    }
}
