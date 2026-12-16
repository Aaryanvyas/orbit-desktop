using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;

// Compiled into the fixture executable only. Never opens a desktop or calls UI Automation.
internal static class ScreenFixture {
    public static void Main() { Drive.TestScreen(); }
}

internal static partial class Drive {
    static void Check(bool ok, [System.Runtime.CompilerServices.CallerLineNumber] int line = 0) {
        if (!ok) throw new InvalidOperationException("Screen fixture line " + line);
    }
    internal static void TestScreen() {
        Check(System.Runtime.InteropServices.Marshal.SizeOf(typeof(WaveHeader)) == 48);
        Check(System.Runtime.InteropServices.Marshal.SizeOf(typeof(WaveFormat)) == 18);
        Check(System.Runtime.InteropServices.Marshal.SizeOf(typeof(Input)) == 40);
        var items = new List<Target> {
            new Target { kind = "editor", label = "Document", x = -1500, y = 50, width = 800, height = 400, identity = "local-only" },
            new Target { kind = "button", label = "Plus", x = -640, y = 50, width = 80, height = 80, identity = "button-id" },
            new Target { kind = "button", label = "Minus", x = 100, y = 50, width = 60, height = 80 }
        };
        var bounds = new Rectangle(-1600, 0, 1600, 900);
        int samples = 0;
        Func<Target, Bitmap> sample = delegate(Target t) {
            Require(t == items[1]);
            samples++;
            var patch = new Bitmap(4, 4);
            patch.SetPixel(1, 1, Color.Red);
            return patch;
        };
        string png = Frame(items, bounds, sample);
        Check(png == Frame(items, bounds, sample) && samples == 2);
        using (var stream = new MemoryStream(Convert.FromBase64String(png)))
        using (var frame = new Bitmap(stream)) {
            Check(frame.Width == 800 && frame.Height == 450);
            Check(frame.GetPixel(0, 0).ToArgb() == Color.Black.ToArgb());
            Check(frame.GetPixel(250, 120).ToArgb() == Color.DarkSlateGray.ToArgb());
            for (int x = 480; x < 520; x++)
                for (int y = 25; y < 65; y++) {
                    var pixel = frame.GetPixel(x, y);
                    Check(pixel.R == pixel.G && pixel.B == pixel.R);
                }
        }
        Check(!Json.Serialize(items).Contains("local-only"));
        string state = Fingerprint(items);
        items[0].identity = "changed";
        Check(state != Fingerprint(items));
        Check(!DoubleEscape(true, 2000) && !DoubleEscape(false, 2010) && DoubleEscape(true, 2120));
        Check(!DoubleEscape(true, 3020));
        reviewing = true;
        Check(!ApprovalKey(119, false, true) && !ApprovalKey(119, true, false));
        Check(ApprovalKey(119, false, false) && !approved);
        Check(ApprovalKey(119, true, false) && approved && !reviewing);
        Check(!ApprovalKey(119, false, false));
        app = "Calculator";
        Check(Automatic("click", items[1]));
        foreach (string label in new [] { "Pay", "Send", "Delete", "Sign in", "Password", "Unknown" }) {
            items[1].label = label;
            Check(!Automatic("click", items[1]));
        }
        paused = true;
        reviewing = true;
        Check(!ApprovalKey(119, false, false));
        Console.WriteLine("Screen masking, identity, confirmation and stop checks passed.");
    }
}
