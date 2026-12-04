package com.gvnd.connect;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.util.Base64;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.os.Build;
import androidx.core.app.NotificationCompat;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.telephony.SmsManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLServerSocketFactory;
import javax.security.auth.x500.X500Principal;

public class MainActivity extends BridgeActivity {
    private volatile ServerSocket activeHttpServer = null;
    private boolean askedPermsOnce = false;
    private long lastBackPressMs = 0;

    @Override
    public void onResume() {
        super.onResume();
        if (!askedPermsOnce) {
            askedPermsOnce = true;
            new Handler(Looper.getMainLooper()).postDelayed(this::requestAllRuntimePermissions, 600);
        }
        attachCustomFileChooser();
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().onResume();
                getBridge().getWebView().resumeTimers();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().onResume();
                getBridge().getWebView().resumeTimers();
            }
        } catch (Exception ignored) {}
    }

    private void attachCustomFileChooser() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().setWebChromeClient(new com.getcapacitor.BridgeWebChromeClient(getBridge()) {
                    @Override
                    public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                        filePathCallback = callback;
                        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        String[] accepts = params != null ? params.getAcceptTypes() : null;
                        intent.setType("*/*");
                        startActivityForResult(Intent.createChooser(intent, "Choose File"), FILE_CHOOSER_REQ);
                        return true;
                    }
                });
            }
        } catch (Exception ignored) {}
    }
    private ValueCallback<Uri[]> filePathCallback;
    private static final int FILE_CHOOSER_REQ = 9001;
    private static final int NATIVE_PICK_REQ = 9002;
    private String pendingNativePickPurpose = "";

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == NATIVE_PICK_REQ) {
            String purpose = pendingNativePickPurpose != null ? pendingNativePickPurpose : "";
            pendingNativePickPurpose = "";
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri uri = data.getData();
                new Thread(() -> {
                    try {
                        String fileName = "selected_file";
                        try (Cursor c = getContentResolver().query(uri, null, null, null, null)) {
                            if (c != null && c.moveToFirst()) {
                                int idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                                if (idx >= 0 && c.getString(idx) != null) fileName = c.getString(idx);
                            }
                        } catch (Exception ignored) {}
                        String mime = getContentResolver().getType(uri);
                        if (mime == null || mime.isEmpty()) mime = "application/octet-stream";
                        byte[] bytes;
                        try (InputStream is = getContentResolver().openInputStream(uri)) {
                            bytes = readAllBytes(is);
                        }
                        String b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
                        String dataUrl = "data:" + mime + ";base64," + b64;
                        String textVal = mime.startsWith("image/") ? "" : new String(bytes, StandardCharsets.UTF_8);
                        JSONObject payload = new JSONObject();
                        payload.put("purpose", purpose);
                        payload.put("name", fileName);
                        payload.put("dataUrl", dataUrl);
                        payload.put("text", textVal);
                        String js = "if(window.__gvndOnNativeFilePicked){window.__gvndOnNativeFilePicked(" + payload.toString() + ");}";
                        runOnUiThread(() -> {
                            try {
                                if (getBridge() != null && getBridge().getWebView() != null) {
                                    getBridge().getWebView().evaluateJavascript(js, null);
                                }
                            } catch (Exception ignored) {}
                        });
                    } catch (Exception ignored) {}
                }).start();
            }
            return;
        }
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) results[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
    private static volatile boolean serverStarted = false;
    private static final ConcurrentHashMap<String, ConcurrentHashMap<String, JSONObject>> rooms = new ConcurrentHashMap<>();
    private static final CopyOnWriteArrayList<JSONObject> signals = new CopyOnWriteArrayList<>();
    private static final ConcurrentHashMap<String, CopyOnWriteArrayList<JSONObject>> meshMail = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, JSONObject> liveSyncPeers = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, JSONObject> liveSyncMsgs = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, byte[]> mediaBlobs = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, String> mediaTypes = new ConcurrentHashMap<>();
    private static final CopyOnWriteArrayList<String> discoveredNodes = new CopyOnWriteArrayList<>();
    private static int nextSignalId = 1;
    private static volatile String discoveredHostIp = "";
    private static volatile boolean smsSentDetected = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                try {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(
                            "(function(){ return window.gvndHandleBack ? String(window.gvndHandleBack()) : \"false\"; })()",
                            val -> {
                                if (!"\"true\"".equals(val) && !"true".equals(val)) {
                                    long now = System.currentTimeMillis();
                                    if (now - lastBackPressMs < 2000) {
                                        finish();
                                    } else {
                                        lastBackPressMs = now;
                                        android.widget.Toast.makeText(MainActivity.this, "App band karne ke liye dobara Back dabayein", android.widget.Toast.LENGTH_SHORT).show();
                                    }
                                }
                            }
                        );
                        return;
                    }
                } catch (Exception ignored) {}
                finish();
            }
        });
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                    filePathCallback = callback;
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    startActivityForResult(Intent.createChooser(intent, "Select File"), FILE_CHOOSER_REQ);
                    return true;
                }
            });
        }
        requestAllRuntimePermissions();
        registerSmsSentObserver();
        startEmbeddedServers();
        startMeshKeepAliveService();
        registerNetworkChangeWatcher();

        try {
            WebView wv = getBridge().getWebView();
            wv.getSettings().setJavaScriptEnabled(true);
            wv.getSettings().setDomStorageEnabled(true);
            wv.getSettings().setMediaPlaybackRequiresUserGesture(false);
            wv.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            wv.getSettings().setAllowUniversalAccessFromFileURLs(true);
            wv.addJavascriptInterface(new WebAppInterface(), "AndroidBridge");
            attachCustomFileChooser();
        } catch (Exception ignored) {}
    }

    private void startMeshKeepAliveService() {
        try {
            Intent svc = new Intent(this, MeshKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {}
    }

    private void registerNetworkChangeWatcher() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                cm.registerDefaultNetworkCallback(new android.net.ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(android.net.Network network) {
                        notifyWebNetworkChanged();
                    }
                    @Override
                    public void onLost(android.net.Network network) {
                        notifyWebNetworkChanged();
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    private void notifyWebNetworkChanged() {
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('gvnd-network-changed'));", null);
                }
            } catch (Exception ignored) {}
        });
    }

    public void requestAllRuntimePermissions() {
        List<String> needed = new ArrayList<>();
        String[] perms = new String[]{
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.WRITE_CONTACTS,
            };
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                needed.add(p);
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            String[] mediaPerms = new String[]{
                "android.permission.POST_NOTIFICATIONS",
                "android.permission.NEARBY_WIFI_DEVICES",
                "android.permission.READ_MEDIA_IMAGES",
                "android.permission.READ_MEDIA_VIDEO",
                "android.permission.READ_MEDIA_AUDIO"
            };
            for (String mp : mediaPerms) {
                if (ContextCompat.checkSelfPermission(this, mp) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(mp);
                }
            }
        } else {
            String[] storePerms = new String[]{
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            };
            for (String sp : storePerms) {
                if (ContextCompat.checkSelfPermission(this, sp) != PackageManager.PERMISSION_GRANTED) {
                    needed.add(sp);
                }
            }
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), 1001);
        }
    }

    private void registerSmsSentObserver() {
        try {
            getContentResolver().registerContentObserver(Uri.parse("content://sms"), true, new ContentObserver(new Handler(Looper.getMainLooper())) {
                @Override
                public void onChange(boolean selfChange) {
                    super.onChange(selfChange);
                    smsSentDetected = true;
                    try {
                        WebView wv = getBridge().getWebView();
                        if (wv != null) {
                            wv.post(() -> wv.evaluateJavascript("window.dispatchEvent(new CustomEvent('gvnd-sms-verified'));", null));
                        }
                    } catch (Exception ignored) {}
                }
            });
        } catch (Exception ignored) {}
    }

    public class WebAppInterface {
        @JavascriptInterface
        public void showNotification(String title, String body, String avatarDataUrl) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                String chId = "gvnd_connect_alerts";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    NotificationChannel ch = new NotificationChannel(chId, "GVND Connect Notifications", NotificationManager.IMPORTANCE_HIGH);
                    ch.enableVibration(true);
                    nm.createNotificationChannel(ch);
                }
                Intent intent = new Intent(MainActivity.this, MainActivity.class);
                intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent pi = PendingIntent.getActivity(MainActivity.this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                NotificationCompat.Builder nb = new NotificationCompat.Builder(MainActivity.this, chId)
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(title != null ? title : "GVND Connect")
                    .setContentText(body != null ? body : "New message")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(pi);
                if (avatarDataUrl != null && avatarDataUrl.contains(",")) {
                    try {
                        byte[] raw = Base64.decode(avatarDataUrl.substring(avatarDataUrl.indexOf(",") + 1), Base64.DEFAULT);
                        Bitmap src = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                        if (src != null) {
                            int sz = 128;
                            Bitmap scaled = Bitmap.createScaledBitmap(src, sz, sz, true);
                            Bitmap out = Bitmap.createBitmap(sz, sz, Bitmap.Config.ARGB_8888);
                            Canvas canvas = new Canvas(out);
                            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                            Rect rect = new Rect(0, 0, sz, sz);
                            canvas.drawCircle(sz / 2f, sz / 2f, sz / 2f, paint);
                            paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
                            canvas.drawBitmap(scaled, rect, rect, paint);
                            nb.setLargeIcon(out);
                        }
                    } catch (Exception ignored) {}
                }
                nm.notify((int) (System.currentTimeMillis() & 0xffff), nb.build());
            } catch (Exception ignored) {}
        }
        @JavascriptInterface
    public String getHostUrl() {
        try {
            String fallbackIp = null;
            for (NetworkInterface intf : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!intf.isUp() || intf.isLoopback()) continue;
                String name = intf.getName().toLowerCase();
                if (name.contains("rmnet") || name.contains("ccmni") || name.contains("pdp") || name.contains("dummy") || name.contains("clat") || name.contains("tun")) continue;
                for (InetAddress addr : Collections.list(intf.getInetAddresses())) {
                    if (!addr.isLoopbackAddress() && addr instanceof Inet4Address) {
                        String ip = addr.getHostAddress();
                        if (ip == null || ip.startsWith("100.")) continue;
                        if (name.contains("ap") || name.contains("swlan") || name.contains("wlan1")) {
                            return "http://" + ip + ":18081";
                        }
                        if (ip.startsWith("10.") && !ip.endsWith(".1")) continue;
                        if (ip.startsWith("192.168.") || ip.startsWith("172.") || (ip.startsWith("10.") && ip.endsWith(".1"))) {
                            if (ip.endsWith(".1")) return "http://" + ip + ":18081";
                            fallbackIp = ip;
                        }
                    }
                }
            }
            if (fallbackIp != null) return "http://" + fallbackIp + ":18081";
        } catch (Exception ignored) {}
        return "Hotspot Off (Pehle Hotspot On Karein)";
    }

        @JavascriptInterface
        public String getHttpsHostUrl() {
            return "https://" + getLocalHotspotIp() + ":18443";
        }

        @JavascriptInterface
        public String getLocalIp() {
            return getLocalHotspotIp();
        }

        @JavascriptInterface
        public String getDiscoveredNodes() {
            return new JSONArray(discoveredNodes).toString();
        }

        @JavascriptInterface
        public void requestPermissionsNow() {
            runOnUiThread(() -> requestAllRuntimePermissions());
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public String getContacts() {
            JSONArray list = new JSONArray();
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestAllRuntimePermissions());
                return "[]";
            }
            try {
                ContentResolver cr = getContentResolver();
                Cursor cur = cr.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                        new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER},
                        null, null, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC");
                if (cur != null) {
                    Set<String> seen = new HashSet<>();
                    while (cur.moveToNext()) {
                        String name = cur.getString(0);
                        String num = cur.getString(1);
                        if (num != null) {
                            String clean = num.replaceAll("[^0-9+]", "");
                            if (!clean.isEmpty() && !seen.contains(clean)) {
                                seen.add(clean);
                                JSONObject o = new JSONObject();
                                o.put("name", name != null ? name : clean);
                                o.put("tel", clean);
                                list.put(o);
                            }
                        }
                    }
                    cur.close();
                }
            } catch (Exception ignored) {}
            return list.toString();
        }

        @JavascriptInterface
        public boolean sendSms(String phoneNumber, String message) {
            try {
                Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phoneNumber)));
                intent.putExtra("sms_body", message);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                smsSentDetected = true;
                new Handler(Looper.getMainLooper()).postDelayed(() -> {
                    try {
                        WebView wv = getBridge().getWebView();
                        if (wv != null) {
                            wv.evaluateJavascript("window.dispatchEvent(new CustomEvent('gvnd-sms-verified'));", null);
                        }
                    } catch (Exception ignored) {}
                }, 3500);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isSmsVerified() {
            return smsSentDetected;
        }

        @JavascriptInterface
        public String saveAndOpenFile(String base64Data, String fileName, String mimeType) {
            try {
                String cleanB64 = base64Data.contains(",") ? base64Data.split(",", 2)[1] : base64Data;
                byte[] bytes = android.util.Base64.decode(cleanB64, android.util.Base64.DEFAULT);
                String safeMime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "application/octet-stream";
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                    values.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, safeMime);
                    values.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/GVND-Connect");
                    android.net.Uri uri = getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (java.io.OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os != null) os.write(bytes);
                        }
                        return "Downloads/GVND-Connect/" + fileName;
                    }
                }
                File pubDir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "GVND-Connect");
                if (!pubDir.exists()) pubDir.mkdirs();
                File out = new File(pubDir, fileName);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(bytes);
                }
                android.media.MediaScannerConnection.scanFile(MainActivity.this, new String[]{out.getAbsolutePath()}, null, null);
                return "Downloads/GVND-Connect/" + fileName;
            } catch (Exception e) {
                try {
                    String cleanB64 = base64Data.contains(",") ? base64Data.split(",", 2)[1] : base64Data;
                    byte[] bytes = android.util.Base64.decode(cleanB64, android.util.Base64.DEFAULT);
                    File fallback = new File(getExternalFilesDir(null), fileName);
                    try (FileOutputStream fos = new FileOutputStream(fallback)) { fos.write(bytes); }
                    return fallback.getAbsolutePath();
                } catch (Exception ignored) {
                    return "";
                }
            }
        }
    }

    public static String getLocalHotspotIp() {
        try {
            String wifi192 = "";
            String apIp = "";
            for (Enumeration<NetworkInterface> en = NetworkInterface.getNetworkInterfaces(); en.hasMoreElements(); ) {
                NetworkInterface intf = en.nextElement();
                if (!intf.isUp() || intf.isLoopback()) continue;
                String name = intf.getName().toLowerCase();
                if (name.contains("rmnet") || name.contains("ccmni") || name.contains("pdp") || name.contains("dummy") || name.contains("clat") || name.contains("tun")) continue;
                for (Enumeration<InetAddress> enumIpAddr = intf.getInetAddresses(); enumIpAddr.hasMoreElements(); ) {
                    InetAddress inetAddress = enumIpAddr.nextElement();
                    if (!inetAddress.isLoopbackAddress() && inetAddress instanceof Inet4Address) {
                        String ip = inetAddress.getHostAddress();
                        if (ip.startsWith("100.")) continue;
                        if (ip.startsWith("10.") && !ip.endsWith(".1")) continue;
                        if (ip.startsWith("192.168.") && ip.endsWith(".1")) return ip;
                        if ((name.contains("ap") || name.contains("swlan") || name.contains("wlan1")) && ip.startsWith("192.168.")) {
                            apIp = ip;
                        }
                        if (ip.startsWith("192.168.") && wifi192.isEmpty()) wifi192 = ip;
                    }
                }
            }
            if (!apIp.isEmpty()) return apIp;
            if (!wifi192.isEmpty()) return wifi192;
            return "192.168.43.1";
        } catch (Exception e) {
            return "192.168.43.1";
        }
    }

    private SSLContext createSelfSignedSslContext() {
        try {
            String alias = "gvnd_local_tls_v1";
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (!ks.containsAlias(alias)) {
                KeyPairGenerator kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
                Calendar start = Calendar.getInstance();
                Calendar end = Calendar.getInstance();
                end.add(Calendar.YEAR, 5);
                KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY)
                        .setKeySize(2048)
                        .setCertificateSubject(new X500Principal("CN=GVND Connect Local Node"))
                        .setCertificateSerialNumber(BigInteger.valueOf(System.currentTimeMillis()))
                        .setCertificateNotBefore(start.getTime())
                        .setCertificateNotAfter(end.getTime())
                        .setDigests(KeyProperties.DIGEST_SHA256)
                        .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                        .build();
                kpg.initialize(spec);
                kpg.generateKeyPair();
            }
            KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            kmf.init(ks, null);
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(kmf.getKeyManagers(), null, null);
            return ctx;
        } catch (Exception e) {
            return null;
        }
    }

    private void startEmbeddedServers() {
        if (serverStarted) return;
        serverStarted = true;

        // 1. UDP Port 18082: LAN/Hotspot Auto-Discovery
        new Thread(() -> {
            try {
                DatagramSocket udp = new DatagramSocket(null);
                udp.setReuseAddress(true);
                udp.setBroadcast(true);
                udp.bind(new InetSocketAddress("0.0.0.0", 18082));

                new Thread(() -> {
                    byte[] buf = new byte[2048];
                    while (true) {
                        try {
                            DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                            udp.receive(pkt);
                            String msg = new String(pkt.getData(), 0, pkt.getLength(), StandardCharsets.UTF_8);
                            JSONObject j = new JSONObject(msg);
                            String senderIp = pkt.getAddress().getHostAddress();
                            if ("GVND_BEACON".equals(j.optString("type")) && !senderIp.equals(getLocalHotspotIp()) && !"127.0.0.1".equals(senderIp)) {
                                discoveredHostIp = senderIp;
                                String url = "http://" + senderIp + ":18081";
                                if (!discoveredNodes.contains(url)) discoveredNodes.add(url);
                            }
                        } catch (Exception ignored) {}
                    }
                }).start();

                while (true) {
                    try {
                        JSONObject beacon = new JSONObject();
                        beacon.put("type", "GVND_BEACON");
                        beacon.put("ip", getLocalHotspotIp());
                        beacon.put("httpPort", 18081);
                        beacon.put("httpsPort", 18443);
                        byte[] data = beacon.toString().getBytes(StandardCharsets.UTF_8);
                        udp.send(new DatagramPacket(data, data.length, InetAddress.getByName("255.255.255.255"), 18082));
                        udp.send(new DatagramPacket(data, data.length, InetAddress.getByName("192.168.43.255"), 18082));
                    } catch (Exception ignored) {}
                    Thread.sleep(2000);
                }
            } catch (Exception ignored) {}
        }).start();

        // 2. Rock-Solid Port 18081 Server (Direct real Socket + PushbackInputStream, zero broken Socket wrappers)
        new Thread(() -> {
            try {
                ServerSocket server = new ServerSocket();
                activeHttpServer = server;
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress("0.0.0.0", 18081), 64);
                while (true) {
                    Socket rawClient = server.accept();
                    new Thread(() -> {
                        try {
                            rawClient.setSoTimeout(10000);
                            rawClient.setTcpNoDelay(true);
                            java.io.PushbackInputStream pbis = new java.io.PushbackInputStream(rawClient.getInputStream(), 8);
                            int firstByte = pbis.read();
                            if (firstByte == -1) { rawClient.close(); return; }
                            pbis.unread(firstByte);
                            if (firstByte == 0x16) {
                                // Browser attempted TLS on HTTP port: close cleanly so browser retries HTTP
                                rawClient.close();
                                return;
                            }
                            handleClientWithStreams(rawClient, pbis, rawClient.getOutputStream(), false);
                        } catch (Exception ignored) {
                            try { rawClient.close(); } catch (Exception ignored2) {}
                        }
                    }).start();
                }
            } catch (Exception ignored) {}
        }).start();

        // 3. HTTPS Port 18443 (Compulsory Dual HTTPS for Browser WebRTC Camera/Mic)
        new Thread(() -> {
            try {
                SSLContext sslCtx = createSelfSignedSslContext();
                if (sslCtx != null) {
                    SSLServerSocketFactory ssf = sslCtx.getServerSocketFactory();
                    SSLServerSocket sslServer = (SSLServerSocket) ssf.createServerSocket();
                    sslServer.setReuseAddress(true);
                    sslServer.bind(new InetSocketAddress("0.0.0.0", 18443));
                    while (true) {
                        Socket client = sslServer.accept();
                        new Thread(() -> handleClient(client, true)).start();
                    }
                }
            } catch (Exception ignored) {}
        }).start();
    }

    private void handleClient(Socket client, boolean isHttps) {
        try {
            handleClientWithStreams(client, client.getInputStream(), client.getOutputStream(), isHttps);
        } catch (Exception ignored) {
            try { client.close(); } catch (Exception ignored2) {}
        }
    }

    private void handleClientWithStreams(Socket client, InputStream in, OutputStream outStream, boolean isHttps) {
        try {
            client.setSoTimeout(10000);
            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int prev = -1, curr;
            int lineEndCount = 0;
            while ((curr = in.read()) != -1) {
                headerBuf.write(curr);
                if (prev == '\r' && curr == '\n') {
                    lineEndCount++;
                    if (lineEndCount == 2) break;
                } else if (curr != '\r') {
                    lineEndCount = 0;
                }
                prev = curr;
            }
            String headerText = headerBuf.toString("UTF-8");
            if (headerText.isEmpty()) { client.close(); return; }
            String[] lines = headerText.split("\r\n");
            String[] parts = lines[0].split(" ");
            String method = parts[0];
            String fullPath = parts.length > 1 ? parts[1] : "/";

            int contentLength = 0;
            String rangeHeader = null;
            String contentType = "application/octet-stream";
            for (int i = 1; i < lines.length; i++) {
                String l = lines[i];
                String lower = l.toLowerCase();
                if (lower.startsWith("content-length:")) contentLength = Integer.parseInt(l.substring(15).trim());
                else if (lower.startsWith("range:")) rangeHeader = l.substring(6).trim();
                else if (lower.startsWith("content-type:")) contentType = l.substring(13).trim();
            }

            byte[] bodyBytes = new byte[contentLength];
            int totalRead = 0;
            while (totalRead < contentLength) {
                int r = in.read(bodyBytes, totalRead, contentLength - totalRead);
                if (r == -1) break;
                totalRead += r;
            }
            String bodyStr = new String(bodyBytes, StandardCharsets.UTF_8);

            if ("OPTIONS".equals(method)) {
                sendJson(client, "{\"ok\":true}");
                return;
            }

            URI uri = new URI("http://localhost" + fullPath);
            String path = uri.getPath();
            Map<String, String> q = parseQuery(uri.getRawQuery());

            if ("/api/info".equals(path) || "/api/health".equals(path)) {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("localIp", getLocalHotspotIp());
                res.put("httpUrl", "http://" + getLocalHotspotIp() + ":18081");
                res.put("httpsUrl", "https://" + getLocalHotspotIp() + ":18443");
                res.put("discoveredHostIp", discoveredHostIp);
                res.put("smsVerified", smsSentDetected);
                sendJson(client, res.toString());
                return;
            }

            // Byte-Range Chunk Media Upload & Streaming (/api/stream/<id>)
            if (path.startsWith("/api/stream/")) {
                String id = path.substring("/api/stream/".length());
                if ("POST".equals(method)) {
                    mediaBlobs.put(id, bodyBytes);
                    mediaTypes.put(id, contentType);
                    sendJson(client, "{\"ok\":true,\"id\":\"" + id + "\"}");
                    return;
                } else {
                    byte[] data = mediaBlobs.get(id);
                    if (data == null) {
                        sendJson(client, "{\"error\":\"not_found\"}");
                        return;
                    }
                    String mime = mediaTypes.getOrDefault(id, "video/webm");
                    sendRangeBytes(client, data, mime, rangeHeader);
                    return;
                }
            }

            if ("/api/rtc".equals(path)) {
                if ("POST".equals(method)) {
                    JSONObject b = bodyStr.isEmpty() ? new JSONObject() : new JSONObject(bodyStr);
                    String op = b.optString("op");
                    String room = b.optString("room", "hub-mrt");
                    if ("leave".equals(op)) {
                        if (rooms.containsKey(room)) rooms.get(room).remove(b.optString("peer"));
                    } else if ("signal".equals(op)) {
                        synchronized (signals) {
                            b.put("id", nextSignalId++);
                            b.put("room", room);
                            signals.add(b);
                            if (signals.size() > 400) signals.remove(0);
                        }
                    }
                    sendJson(client, "{\"ok\":true}");
                    return;
                } else {
                    String room = q.getOrDefault("room", "hub-mrt");
                    String peer = q.getOrDefault("peer", "");
                    String name = q.getOrDefault("name", peer);
                    int since = 0;
                    try { since = Integer.parseInt(q.getOrDefault("since", "0")); } catch (Exception ignored) {}

                    rooms.putIfAbsent(room, new ConcurrentHashMap<>());
                    long now = System.currentTimeMillis();
                    if (!peer.isEmpty()) {
                        JSONObject pObj = new JSONObject();
                        pObj.put("id", peer);
                        pObj.put("name", name.isEmpty() ? peer : name);
                        pObj.put("ts", now);
                        rooms.get(room).put(peer, pObj);
                    }

                    JSONArray roster = new JSONArray();
                    Iterator it = rooms.get(room).entrySet().iterator();
                    while (it.hasNext()) {
                        Map.Entry e = (Map.Entry) it.next();
                        if (now - ((JSONObject) e.getValue()).optLong("ts") > 25000) it.remove();
                        else {
                            JSONObject item = new JSONObject();
                            item.put("id", ((JSONObject) e.getValue()).optString("id"));
                            item.put("name", ((JSONObject) e.getValue()).optString("name"));
                            roster.put(item);
                        }
                    }

                    JSONArray inbox = new JSONArray();
                    int cursor = since;
                    synchronized (signals) {
                        for (JSONObject s : signals) {
                            int sid = s.optInt("id");
                            if (room.equals(s.optString("room")) && sid > since && (peer.isEmpty() || peer.equals(s.optString("to")))) {
                                inbox.put(s);
                                if (sid > cursor) cursor = sid;
                            }
                        }
                    }
                    JSONObject res = new JSONObject();
                    res.put("peers", roster);
                    res.put("signals", inbox);
                    res.put("cursor", cursor);
                    res.put("lastId", cursor);
                    sendJson(client, res.toString());
                    return;
                }
            }

            if ("/api/mesh".equals(path)) {
                if ("POST".equals(method)) {
                    JSONObject b = bodyStr.isEmpty() ? new JSONObject() : new JSONObject(bodyStr);
                    String action = b.optString("action", "");
                    if ("ack".equals(action)) {
                        String mid = b.optString("id", "");
                        String st = b.optString("status", "delivered");
                        if (!mid.isEmpty() && liveSyncMsgs.containsKey(mid)) {
                            try { liveSyncMsgs.get(mid).put("status", st); } catch (Exception ignored) {}
                        }
                        sendJson(client, "{\"ok\":true}");
                        return;
                    }
                    if ("sync".equals(action)) {
                        long now = System.currentTimeMillis();
                        JSONObject peerObj = b.optJSONObject("peer");
                        if (peerObj != null && !peerObj.optString("globalId").isEmpty()) {
                            try { peerObj.put("lastSeen", now); } catch (Exception ignored) {}
                            liveSyncPeers.put(peerObj.optString("globalId").toLowerCase(), peerObj);
                        }
                        JSONArray outbox = b.optJSONArray("outbox");
                        if (outbox != null) {
                            for (int i = 0; i < outbox.length(); i++) {
                                JSONObject m = outbox.optJSONObject(i);
                                if (m != null && !m.optString("id").isEmpty()) {
                                    String mid = m.optString("id");
                                    JSONObject prevLive = liveSyncMsgs.get(mid);
                                    String prevSt = prevLive != null ? prevLive.optString("status", "") : "";
                                    String curSt = m.optString("status", "sent");
                                    String finalSt = "read".equals(prevSt) ? "read" : "delivered".equals(prevSt) ? "delivered" : ("queued".equals(curSt) ? "sent" : curSt);
                                    try { m.put("status", finalSt); } catch (Exception ignored) {}
                                    liveSyncMsgs.put(mid, m);
                                }
                            }
                        }
                        JSONArray peersArr = new JSONArray();
                        for (Map.Entry<String, JSONObject> e : liveSyncPeers.entrySet()) {
                            if (now - e.getValue().optLong("lastSeen", 0) > 60000) {
                                liveSyncPeers.remove(e.getKey());
                            } else {
                                peersArr.put(e.getValue());
                            }
                        }
                        JSONArray msgsArr = new JSONArray();
                        for (JSONObject m : liveSyncMsgs.values()) msgsArr.put(m);
                        JSONObject syncRes = new JSONObject();
                        syncRes.put("ok", true);
                        syncRes.put("peers", peersArr);
                        syncRes.put("messages", msgsArr);
                        sendJson(client, syncRes.toString());
                        return;
                    }
                }
                String uid = q.getOrDefault("uid", "global");
                if ("POST".equals(method)) {
                    JSONObject b = bodyStr.isEmpty() ? new JSONObject() : new JSONObject(bodyStr);
                    String target = b.optString("to", uid);
                    meshMail.putIfAbsent(target, new CopyOnWriteArrayList<>());
                    meshMail.get(target).add(b);
                    sendJson(client, "{\"ok\":true}");
                    return;
                } else {
                    JSONArray items = new JSONArray();
                    if (meshMail.containsKey(uid)) {
                        for (JSONObject m : meshMail.get(uid)) items.put(m);
                    }
                    JSONObject res = new JSONObject();
                    res.put("app", "GVND Connect");
                    res.put("items", items);
                    res.put("messages", items);
                    sendJson(client, res.toString());
                    return;
                }
            }

            // Serve embedded web assets from Android assets/public for browser users connecting via Hotspot IP
            String assetPath = path.equals("/") ? "public/index.html" : "public" + path;
            try (InputStream assetIn = getAssets().open(assetPath)) {
                byte[] assetBytes = readAllBytes(assetIn);
                String mime = guessMime(assetPath);
                sendRangeBytes(client, assetBytes, mime, rangeHeader);
            } catch (Exception e) {
                try (InputStream indexIn = getAssets().open("public/index.html")) {
                    byte[] indexBytes = readAllBytes(indexIn);
                    sendRangeBytes(client, indexBytes, "text/html; charset=utf-8", null);
                } catch (Exception ex) {
                    sendJson(client, "{\"ok\":true,\"app\":\"GVND Connect v1.0.1\"}");
                }
            }
        } catch (Exception ignored) {
        } finally {
            try { client.close(); } catch (Exception ignored) {}
        }
    }

    private void sendRangeBytes(Socket client, byte[] data, String mime, String rangeHeader) throws IOException {
        OutputStream out = client.getOutputStream();
        int total = data.length;
        if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
            String[] rParts = rangeHeader.substring(6).split("-");
            int start = Integer.parseInt(rParts[0]);
            int end = (rParts.length > 1 && !rParts[1].isEmpty()) ? Math.min(Integer.parseInt(rParts[1]), total - 1) : Math.min(start + 524287, total - 1);
            int len = Math.max(0, end - start + 1);
            String headers = "HTTP/1.1 206 Partial Content\r\n" +
                    "Content-Type: " + mime + "\r\n" +
                    "Accept-Ranges: bytes\r\n" +
                    "Content-Range: bytes " + start + "-" + end + "/" + total + "\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Content-Length: " + len + "\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(data, start, len);
        } else {
            String headers = "HTTP/1.1 200 OK\r\n" +
                    "Content-Type: " + mime + "\r\n" +
                    "Accept-Ranges: bytes\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Connection: close\r\n" +
                    "Content-Length: " + total + "\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.UTF_8));
            out.write(data);
        }
        out.flush();
    }

    private void sendJson(Socket client, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 200 OK\r\n" +
                "Content-Type: application/json; charset=utf-8\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Access-Control-Allow-Methods: GET,POST,OPTIONS\r\n" +
                "Access-Control-Allow-Headers: Content-Type,Range\r\n" +
                "Connection: close\r\n" +
                "Content-Length: " + bytes.length + "\r\n\r\n";
        OutputStream out = client.getOutputStream();
        out.write(headers.getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    private byte[] readAllBytes(InputStream in) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int r;
        while ((r = in.read(buf)) != -1) baos.write(buf, 0, r);
        return baos.toByteArray();
    }

    private String guessMime(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".mp4")) return "video/mp4";
        if (path.endsWith(".webm")) return "video/webm";
        return "application/octet-stream";
    }

    private Map<String, String> parseQuery(String raw) {
        Map<String, String> map = new HashMap<>();
        if (raw == null || raw.isEmpty()) return map;
        for (String pair : raw.split("&")) {
            String[] kv = pair.split("=", 2);
            try {
                String k = URLDecoder.decode(kv[0], "UTF-8");
                String v = kv.length > 1 ? URLDecoder.decode(kv[1], "UTF-8") : "";
                map.put(k, v);
            } catch (Exception ignored) {}
        }
        return map;
    }

        private void startLocalMeshHttpServer() {
        new Thread(() -> {
            try (ServerSocket server = new ServerSocket()) {
                server.setReuseAddress(true);
                server.bind(new java.net.InetSocketAddress("0.0.0.0", 18081));
                while (!server.isClosed()) {
                    try {
                        Socket client = server.accept();
                        new Thread(() -> {
                            try (Socket c = client) {
                                c.setSoTimeout(5000);
                                InputStream in = c.getInputStream();
                                OutputStream out = c.getOutputStream();
                                byte[] buf = new byte[4096];
                                int r = in.read(buf);
                                if (r <= 0) return;
                                if ((buf[0] & 0xFF) == 0x16) return;
                                String req = new String(buf, 0, r);
                                String path = "public/index.html";
                                if (req.startsWith("GET ")) {
                                    String rawPath = req.split(" ")[1].split("\\?")[0];
                                    if (rawPath.length() > 1) path = "public" + rawPath;
                                }
                                byte[] body;
                                String mime = "text/html; charset=utf-8";
                                if (path.endsWith(".js") || path.endsWith(".mjs")) mime = "application/javascript; charset=utf-8";
                                else if (path.endsWith(".css")) mime = "text/css; charset=utf-8";
                                else if (path.endsWith(".svg")) mime = "image/svg+xml";
                                else if (path.endsWith(".png")) mime = "image/png";
                                else if (path.endsWith(".jpg") || path.endsWith(".jpeg")) mime = "image/jpeg";
                                else if (path.endsWith(".json")) mime = "application/json";
                                try (InputStream assetIn = getAssets().open(path)) {
                                    java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream(); byte[] tmp = new byte[4096]; int n; while ((n = assetIn.read(tmp)) != -1) baos.write(tmp, 0, n); body = baos.toByteArray();
                                } catch (Exception e) {
                                    try (InputStream idxIn = getAssets().open("public/index.html")) {
                                        java.io.ByteArrayOutputStream baos2 = new java.io.ByteArrayOutputStream(); byte[] tmp2 = new byte[4096]; int n2; while ((n2 = idxIn.read(tmp2)) != -1) baos2.write(tmp2, 0, n2); body = baos2.toByteArray();
                                        mime = "text/html; charset=utf-8";
                                    }
                                }
                                String hdr = "HTTP/1.1 200 OK\r\nContent-Type: " + mime + "\r\nContent-Length: " + body.length + "\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
                                out.write(hdr.getBytes());
                                out.write(body);
                                out.flush();
                            } catch (Exception ignored) {}
                        }).start();
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
        }).start();
    }
}
