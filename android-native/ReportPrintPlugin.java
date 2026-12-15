package ir.roadmarking.app;

import android.app.Activity;
import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ReportPrint")
public class ReportPrintPlugin extends Plugin {
    @PluginMethod
    public void printReport(PluginCall call) {
        String html = call.getString("html");
        String orientation = call.getString("orientation");
        if (html == null || html.isEmpty()
                || (!"portrait".equals(orientation) && !"landscape".equals(orientation))) {
            call.reject("محتوای گزارش یا جهت چاپ معتبر نیست.");
            return;
        }

        Activity activity = getActivity();
        activity.runOnUiThread(() -> preparePrint(activity, call, html, orientation));
    }

    private void preparePrint(Activity activity, PluginCall call, String html, String orientation) {
        PrintManager manager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
        if (manager == null || activity.isFinishing()) {
            call.reject("سرویس چاپ اندروید در دسترس نیست.");
            return;
        }

        WebView document = new WebView(activity);
        document.getSettings().setJavaScriptEnabled(false);
        document.getSettings().setBlockNetworkLoads(true);
        document.getSettings().setAllowFileAccess(false);
        document.getSettings().setAllowContentAccess(false);
        document.setWebViewClient(new WebViewClient() {
            private boolean submitted;

            @Override
            public void onPageFinished(WebView view, String url) {
                if (submitted) return;
                submitted = true;
                try {
                    String title = "گزارش عملیات خط‌کشی";
                    PrintAttributes.MediaSize a4 = PrintAttributes.MediaSize.ISO_A4;
                    PrintAttributes attributes = new PrintAttributes.Builder()
                            .setMediaSize("landscape".equals(orientation) ? a4.asLandscape() : a4.asPortrait())
                            .build();
                    PrintDocumentAdapter adapter = document.createPrintDocumentAdapter(title);
                    manager.print(title, new PrintDocumentAdapter() {
                        @Override
                        public void onStart() {
                            adapter.onStart();
                        }

                        @Override
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                             CancellationSignal cancellation, LayoutResultCallback callback, Bundle extras) {
                            adapter.onLayout(oldAttributes, newAttributes, cancellation, callback, extras);
                        }

                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                                            CancellationSignal cancellation, WriteResultCallback callback) {
                            adapter.onWrite(pages, destination, cancellation, callback);
                        }

                        @Override
                        public void onFinish() {
                            try {
                                adapter.onFinish();
                            } finally {
                                document.destroy();
                            }
                        }
                    }, attributes);
                    call.resolve();
                } catch (RuntimeException error) {
                    document.destroy();
                    call.reject("باز کردن پنجره چاپ اندروید انجام نشد.", error);
                }
            }
        });
        document.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }
}
