using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var window = new Form {
            Text = "Hemitone",
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(1180, 760),
            MinimumSize = new Size(640, 480),
            BackColor = Color.FromArgb(19, 19, 22)
        };
        var view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = window.BackColor };
        window.Controls.Add(view);
        window.Shown += async (_, _) => {
            try {
                var editor = Path.Combine(AppContext.BaseDirectory, "editor");
                if (!File.Exists(Path.Combine(editor, "index.html")))
                    throw new FileNotFoundException("Extract the complete Hemitone ZIP before opening the app.");
                var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Hemitone", "WebView2");
                var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
                await view.EnsureCoreWebView2Async(environment);
                var core = view.CoreWebView2;
                const string origin = "https://hemitone.invalid";
                core.SetVirtualHostNameToFolderMapping("hemitone.invalid", editor, CoreWebView2HostResourceAccessKind.Deny);
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.NavigationStarting += (_, e) => e.Cancel = e.Uri != origin + "/index.html";
                core.NewWindowRequested += (_, e) => e.Handled = true;
                core.DownloadStarting += async (_, e) => {
                    // Leave the WebView2 callback before starting the modal message loop.
                    using var deferral = e.GetDeferral();
                    e.Handled = true;
                    await Task.Yield();
                    if (window.IsDisposed) { e.Cancel = true; return; }
                    using var picker = new SaveFileDialog {
                        FileName = Path.GetFileName(e.ResultFilePath),
                        Filter = "All files (*.*)|*.*"
                    };
                    if (picker.ShowDialog(window) == DialogResult.OK) e.ResultFilePath = picker.FileName;
                    else e.Cancel = true;
                };
                core.Navigate(origin + "/index.html");
            } catch (Exception error) {
                if (window.IsDisposed) return;
                MessageBox.Show(window, error is WebView2RuntimeNotFoundException ?
                    "Install Microsoft Edge WebView2 Runtime, then reopen Hemitone." : error.Message,
                    "Hemitone could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
                window.Close();
            }
        };
        Application.Run(window);
    }
}
