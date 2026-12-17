// No windows or desktop reads. The mock receives only the user-selected rectangle.
using System;
using System.Drawing;
using System.IO;

internal static class PickerFixture {
    static void Check(bool ok, [System.Runtime.CompilerServices.CallerLineNumber] int line = 0) {
        if (!ok) throw new InvalidOperationException("Picker fixture line " + line);
    }
    public static void Main() {
        Check(Drive.RejectOwnPicker());
        bool visible = false;
        Drive.ShowBanner(() => visible, () => { visible = true; });
        Check(visible);
        bool hidden = false;
        try { Drive.ShowBanner(() => false, delegate {}); }
        catch (InvalidOperationException) { hidden = true; }
        Check(hidden);
        Drive.PermitElement(true, true, true, false);
        Drive.PermitElement(false, true, false, false);
        foreach (string bad in new [] { "nested", "password", "unidentified" }) {
            bool blocked = false;
            try { Drive.PermitElement(false, bad != "unidentified", bad == "nested", bad == "password"); }
            catch (InvalidOperationException) { blocked = true; }
            Check(blocked);
        }
        foreach (int scale in new [] { 125, 150, 200 }) {
            int w = 1600 * scale / 100;
            var monitor = new Rectangle(-w, -180, w, 900 * scale / 100);
            var start = new Point(-w + 280, -150);
            var end = new Point(-w + 300, -100);
            var selected = OrbitSnip.Box(end, start);
            Check(selected == OrbitSnip.Box(start, end) && selected == new Rectangle(start, new Size(20, 50)));
            int checks = 0, copies = 0;
            using (var output = new MemoryStream()) {
                OrbitSnip.WriteSelection(selected, monitor, delegate { checks++; }, delegate(Graphics g, Rectangle r) {
                    Check(r == selected && copies++ == 0 && checks == 1);
                    g.Clear(Color.White);
                    g.FillRectangle(Brushes.Blue, 1, 1, 10, 10);
                }, output);
                output.Position = 0;
                using (var image = new Bitmap(output)) {
                    Check(image.Size == selected.Size && image.GetPixel(5, 5).B == 255 && image.GetPixel(5, 5).R == 0);
                }
                Check(checks == 2 && copies == 1);
            }
            foreach (var bad in new [] { new Rectangle(-4, 0, 20, 20), new Rectangle(-w - 1, 10, 200, 10),
                    new Rectangle(-w, -181, 50, 50), new Rectangle(start, new Size(1, 80)), Rectangle.Empty }) {
                bool refused = false;
                try { OrbitSnip.WriteSelection(bad, monitor, delegate { checks++; },
                    delegate { copies++; }, Stream.Null); } catch (InvalidOperationException) { refused = true; }
                Check(refused && checks == 2 && copies == 1);
            }
            foreach (int invalidate in new [] { 1, 2 }) {
                checks = copies = 0;
                using (var output = new MemoryStream()) {
                    bool refused = false;
                    try { OrbitSnip.WriteSelection(selected, monitor, delegate {
                        if (++checks == invalidate) throw new InvalidOperationException();
                    }, delegate { copies++; }, output); } catch (InvalidOperationException) { refused = true; }
                    Check(refused && output.Length == 0 && copies == invalidate - 1);
                }
            }
        }
    }
}

internal static partial class Drive {
    internal static bool RejectOwnPicker() { return Never.Contains("orbitsnip"); }
}
