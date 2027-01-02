package com.cybercorvus.grandjob.nativebridge;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.LayerDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Properties;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.Authenticator;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.PasswordAuthentication;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.internet.MimeUtility;

/**
 * GrandJob native helpers.
 *  - sendMail:       send an email with attachments through the company's SMTP server
 *  - composeEmail:   open the phone's email app with recipients and an attachment filled in
 *  - createDocument: let the user pick where a file goes (e.g. Google Drive) and keep access to it
 *  - writeToUri:     overwrite a file the user picked earlier (automatic backups)
 *  - saveCopy:       one-off "save a copy" of a file to any location the user picks
 *  - canWrite:       check we still have access to a picked file
 *  - listFolder, readFolderFile: read a picked folder (stock sync)
 *
 * It also keeps the app clear of the status bar, navigation bar and the
 * on-screen keyboard, so the field being typed in is never hidden.
 */
@CapacitorPlugin(name = "GrandJobNative")
public class GrandJobNativePlugin extends Plugin {

    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private static final int GREEN = 0xFF1E5B3F;
    private static final int CONCRETE = 0xFFEEF0EC;

    // ------------------------------------------------------- screen + keyboard

    private ActivityResultLauncher<IntentSenderRequest> googleLauncher;
    private PluginCall googleCall;

    @Override
    public void load() {
        // Must be registered while the activity is being created.
        googleLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(), this::onGoogleResult);
        getActivity().runOnUiThread(this::fitAroundBarsAndKeyboard);
    }

    // ------------------------------------------------------------ cloud sign-in

    /** POST a form (OAuth token requests) from the app itself, not the web view. */
    @PluginMethod
    public void httpPostForm(PluginCall call) {
        io.execute(() -> {
            HttpURLConnection c = null;
            try {
                JSObject form = call.getObject("form", new JSObject());
                StringBuilder body = new StringBuilder();
                Iterator<String> keys = form.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    if (body.length() > 0) body.append('&');
                    body.append(URLEncoder.encode(k, "UTF-8")).append('=').append(URLEncoder.encode(form.getString(k), "UTF-8"));
                }
                c = (HttpURLConnection) new URL(call.getString("url")).openConnection();
                c.setRequestMethod("POST");
                c.setConnectTimeout(20000);
                c.setReadTimeout(30000);
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                c.setRequestProperty("Accept", "application/json");
                try (OutputStream os = c.getOutputStream()) {
                    os.write(body.toString().getBytes(StandardCharsets.UTF_8));
                }
                int status = c.getResponseCode();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] b = new byte[8192];
                    int n;
                    while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                    in.close();
                }
                JSObject ret = new JSObject();
                ret.put("status", status);
                ret.put("body", buf.toString("UTF-8"));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(describe(e), "HTTP", e);
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    /** Google Drive access through Android's own Google sign-in (no password in the app). */
    @PluginMethod
    public void googleAuthorize(PluginCall call) {
        List<Scope> scopes = new ArrayList<>();
        JSArray req = call.getArray("scopes");
        try {
            for (int i = 0; req != null && i < req.length(); i++) scopes.add(new Scope(req.getString(i)));
        } catch (Exception e) {
            call.reject("Bad scopes", "ARGS", e);
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        Identity.getAuthorizationClient(getActivity()).authorize(request)
                .addOnSuccessListener(result -> {
                    if (result.hasResolution() && result.getPendingIntent() != null) {
                        googleCall = call;
                        googleLauncher.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                    } else {
                        resolveGoogle(call, result);
                    }
                })
                .addOnFailureListener(e -> call.reject("Google sign-in failed: " + describe(e), "GOOGLE", e));
    }

    private void onGoogleResult(ActivityResult r) {
        PluginCall call = googleCall;
        googleCall = null;
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || r.getData() == null) {
            call.reject("Google sign-in was cancelled.", "CANCELLED");
            return;
        }
        try {
            AuthorizationResult result = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(r.getData());
            resolveGoogle(call, result);
        } catch (Exception e) {
            call.reject("Google sign-in failed: " + describe(e), "GOOGLE", e);
        }
    }

    private void resolveGoogle(PluginCall call, AuthorizationResult result) {
        if (result.getAccessToken() == null) {
            call.reject("Google didn't give access to Drive.", "GOOGLE");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", result.getAccessToken());
        call.resolve(ret);
    }

    /**
     * Draw edge to edge on every Android version and move the web view in from
     * the system bars and the keyboard ourselves. Android 15 no longer shrinks
     * the app when the keyboard opens, which left the keyboard covering fields.
     */
    private void fitAroundBarsAndKeyboard() {
        try {
            Window window = getActivity().getWindow();
            WindowCompat.setDecorFitsSystemWindows(window, false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightStatusBars(false);
            bars.setAppearanceLightNavigationBars(true);

            View webView = getBridge().getWebView();
            View parent = (View) webView.getParent();
            // Green behind the status bar (matches the app's header), light grey elsewhere.
            LayerDrawable bg = new LayerDrawable(new Drawable[] { new ColorDrawable(CONCRETE), new ColorDrawable(GREEN) });
            bg.setLayerGravity(1, Gravity.TOP | Gravity.FILL_HORIZONTAL);
            bg.setLayerHeight(1, 0);
            parent.setBackground(bg);

            ViewCompat.setOnApplyWindowInsetsListener(parent, (v, insets) -> {
                Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                ViewGroup.LayoutParams raw = webView.getLayoutParams();
                if (raw instanceof ViewGroup.MarginLayoutParams) {
                    ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) raw;
                    int bottom = Math.max(sys.bottom, ime.bottom);
                    if (lp.topMargin != sys.top || lp.bottomMargin != bottom || lp.leftMargin != sys.left || lp.rightMargin != sys.right) {
                        lp.topMargin = sys.top;
                        lp.bottomMargin = bottom;
                        lp.leftMargin = sys.left;
                        lp.rightMargin = sys.right;
                        webView.setLayoutParams(lp);
                    }
                }
                bg.setLayerHeight(1, sys.top);
                bg.invalidateSelf();
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(parent);
        } catch (Exception e) {
            Log.e("GrandJob", "Could not set up screen insets", e);
        }
    }

    // ------------------------------------------------------------------ email

    @PluginMethod
    public void sendMail(PluginCall call) {
        io.execute(() -> {
            try {
                String host = call.getString("host", "").trim();
                int port = call.getInt("port", 587);
                String security = call.getString("security", "starttls");
                String user = call.getString("username", "").trim();
                // Microsoft 365 "Sign in with Microsoft": an OAuth access token instead of a password.
                String oauthToken = call.getString("oauthToken", "");
                String pass = oauthToken.isEmpty() ? call.getString("password", "") : oauthToken;
                if (host.isEmpty()) {
                    call.reject("Add the SMTP server name in Settings.", "CONFIG");
                    return;
                }

                Properties props = new Properties();
                props.put("mail.smtp.host", host);
                props.put("mail.smtp.port", String.valueOf(port));
                props.put("mail.smtp.auth", user.isEmpty() ? "false" : "true");
                // These two sign-in methods are left out of the app (see mail-send-only/excludes.txt).
                props.put("mail.smtp.auth.ntlm.disable", "true");
                props.put("mail.smtp.auth.digest-md5.disable", "true");
                if (!oauthToken.isEmpty()) {
                    props.put("mail.smtp.auth.mechanisms", "XOAUTH2");
                    props.put("mail.smtp.auth.login.disable", "true");
                    props.put("mail.smtp.auth.plain.disable", "true");
                }
                props.put("mail.smtp.connectiontimeout", "20000");
                props.put("mail.smtp.timeout", "60000");
                props.put("mail.smtp.writetimeout", "120000");
                if ("ssl".equals(security)) {
                    props.put("mail.smtp.ssl.enable", "true");
                    props.put("mail.smtp.ssl.checkserveridentity", "true");
                } else if ("starttls".equals(security)) {
                    props.put("mail.smtp.starttls.enable", "true");
                    props.put("mail.smtp.starttls.required", "true");
                    props.put("mail.smtp.ssl.checkserveridentity", "true");
                }

                Session session = user.isEmpty()
                        ? Session.getInstance(props)
                        : Session.getInstance(props, new Authenticator() {
                            @Override
                            protected PasswordAuthentication getPasswordAuthentication() {
                                return new PasswordAuthentication(user, pass);
                            }
                        });

                MimeMessage msg = new MimeMessage(session);
                msg.setFrom(new InternetAddress(call.getString("from", ""), call.getString("fromName", ""), "UTF-8"));
                InternetAddress[] to = addresses(call.getArray("to"));
                if (to.length == 0) {
                    call.reject("Add at least one email address.", "NO_RECIPIENTS");
                    return;
                }
                msg.setRecipients(Message.RecipientType.TO, to);
                InternetAddress[] cc = addresses(call.getArray("cc"));
                if (cc.length > 0) msg.setRecipients(Message.RecipientType.CC, cc);
                String replyTo = call.getString("replyTo", "");
                if (!replyTo.trim().isEmpty()) msg.setReplyTo(InternetAddress.parse(replyTo));
                msg.setSubject(call.getString("subject", ""), "UTF-8");
                msg.setSentDate(new Date());

                MimeMultipart body = new MimeMultipart();
                MimeBodyPart text = new MimeBodyPart();
                text.setText(call.getString("text", ""), "UTF-8");
                body.addBodyPart(text);

                JSArray attachments = call.getArray("attachments");
                if (attachments != null) {
                    for (int i = 0; i < attachments.length(); i++) {
                        JSONObject a = attachments.getJSONObject(i);
                        File f = fileFromPath(a.getString("path"));
                        MimeBodyPart part = new MimeBodyPart();
                        part.attachFile(f, a.optString("mimeType", "application/octet-stream"), null);
                        part.setFileName(MimeUtility.encodeText(a.optString("filename", f.getName()), "UTF-8", null));
                        body.addBodyPart(part);
                    }
                }
                msg.setContent(body);
                Transport.send(msg);
                call.resolve();
            } catch (AuthenticationFailedException e) {
                call.reject("The email server didn't accept the username or password. For Gmail and Outlook use an app password.", "AUTH", e);
            } catch (MessagingException e) {
                call.reject(describe(e), "SEND", e);
            } catch (Exception e) {
                call.reject(describe(e), "SEND", e);
            }
        });
    }

    @PluginMethod
    public void composeEmail(PluginCall call) {
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(call.getString("mimeType", "application/pdf"));
            send.putExtra(Intent.EXTRA_EMAIL, strings(call.getArray("to")));
            send.putExtra(Intent.EXTRA_CC, strings(call.getArray("cc")));
            send.putExtra(Intent.EXTRA_SUBJECT, call.getString("subject", ""));
            send.putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
            String path = call.getString("path");
            if (path != null) {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", fileFromPath(path));
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri("", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            Intent chooser = Intent.createChooser(send, call.getString("title", "Send the report"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(describe(e), "COMPOSE", e);
        }
    }

    /** Open a web address in the app that handles it (Google Maps for a maps link). Only https. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://")) { call.reject("Only https links can be opened", "URL"); return; }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            view.addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(view);
            call.resolve();
        } catch (Exception e) {
            call.reject(describe(e), "URL", e);
        }
    }

    // ------------------------------------------------------------ files (SAF)

    @PluginMethod
    public void createDocument(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/octet-stream"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("fileName", "GrandJob.gjbackup"));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "documentCreated");
    }

    @ActivityCallback
    private void documentCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = pickedUri(result);
        if (uri == null) {
            call.reject("No location chosen.", "CANCELLED");
            return;
        }
        boolean persisted = persist(uri);
        String path = call.getString("path");
        if (path == null) {
            call.resolve(describeUri(uri, persisted));
            return;
        }
        io.execute(() -> {
            try {
                copyFileToUri(fileFromPath(path), uri);
                call.resolve(describeUri(uri, persisted));
            } catch (Exception e) {
                call.reject(describe(e), "WRITE", e);
            }
        });
    }

    /** One-off save: pick a location and copy `path` there. */
    @PluginMethod
    public void saveCopy(PluginCall call) {
        createDocument(call);
    }

    @PluginMethod
    public void writeToUri(PluginCall call) {
        io.execute(() -> {
            try {
                Uri uri = Uri.parse(call.getString("uri", ""));
                copyFileToUri(fileFromPath(call.getString("path", "")), uri);
                call.resolve(describeUri(uri, true));
            } catch (SecurityException e) {
                call.reject("GrandJob no longer has access to the backup file. Add the cloud location again in Settings → Cloud storage.", "NO_ACCESS", e);
            } catch (Exception e) {
                call.reject(describe(e), "WRITE", e);
            }
        });
    }

    /** Choose a folder (from any app that offers folders) to keep report PDFs in. */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "folderPicked");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no folder picker.", "NO_PICKER", e);
        }
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = pickedUri(result);
        if (uri == null) {
            call.reject("No location chosen.", "CANCELLED");
            return;
        }
        boolean persisted = persist(uri);
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("persisted", persisted);
        ret.put("provider", uri.getAuthority() != null ? uri.getAuthority() : "");
        String name = null;
        try {
            DocumentFile d = DocumentFile.fromTreeUri(getContext(), uri);
            if (d != null) name = d.getName();
        } catch (Exception ignored) {
        }
        ret.put("name", name != null ? name : "");
        call.resolve(ret);
    }

    /** Write `path` as `fileName` into a chosen folder, replacing a file of the same name. */
    @PluginMethod
    public void writeToFolder(PluginCall call) {
        io.execute(() -> {
            try {
                Uri tree = Uri.parse(call.getString("uri", ""));
                String fileName = call.getString("fileName", "report.pdf");
                String mime = call.getString("mimeType", "application/pdf");
                DocumentFile dir = DocumentFile.fromTreeUri(getContext(), tree);
                if (dir == null || !dir.canWrite()) throw new SecurityException("no access");
                boolean exactName = Boolean.TRUE.equals(call.getBoolean("exactName", false));
                DocumentFile target = null;
                if (exactName) {
                    // A cloud app's list can arrive late: wait for it, or a second copy would be made.
                    for (String[] f : children(tree, false)) {
                        if (f[1].equals(fileName)) target = DocumentFile.fromSingleUri(getContext(), DocumentsContract.buildDocumentUriUsingTree(tree, f[0]));
                    }
                } else {
                    target = dir.findFile(fileName);
                }
                boolean made = target == null;
                if (made) target = dir.createFile(mime, fileName);
                if (target == null) throw new IOException("Couldn't create the file in that folder.");
                // Stock sync finds files by name, so a renamed one would be lost and made again every time.
                if (exactName && made && !fileName.equals(target.getName())) {
                    target.delete();
                    throw new IOException("The stock file couldn't be saved under its own name. Sync again, and if it keeps happening choose another folder.");
                }
                copyFileToUri(fileFromPath(call.getString("path", "")), target.getUri());
                JSObject ret = new JSObject();
                ret.put("name", target.getName() != null ? target.getName() : fileName);
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject("GrandJob no longer has access to that folder. Choose it again in Settings → Cloud storage.", "NO_ACCESS", e);
            } catch (Exception e) {
                call.reject(describe(e), "WRITE", e);
            }
        });
    }

    /** The files in a chosen folder: {files: [{id, name, modified, size}]}. Used by stock sync. */
    @PluginMethod
    public void listFolder(PluginCall call) {
        io.execute(() -> {
            try {
                JSArray files = new JSArray();
                for (String[] f : children(Uri.parse(call.getString("uri", "")), true)) {
                    JSObject o = new JSObject();
                    o.put("id", f[0]);
                    o.put("name", f[1]);
                    o.put("size", f[3]);
                    o.put("modified", f[2]);
                    files.put(o);
                }
                JSObject ret = new JSObject();
                ret.put("files", files);
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject("GrandJob no longer has access to that folder.", "NO_ACCESS", e);
            } catch (Exception e) {
                call.reject(describe(e), "READ", e);
            }
        });
    }

    /**
     * Read a text file (UTF-8) from a chosen folder, by the id and size in its list: {text, stale}. Used by stock sync.
     * stale: the size isn't the one in the list, so the cloud app may have handed over an older copy.
     */
    @PluginMethod
    public void readFolderFile(PluginCall call) {
        io.execute(() -> {
            try {
                Uri tree = Uri.parse(call.getString("uri", ""));
                String name = call.getString("name", "");
                String size = call.getString("size", "");
                Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, call.getString("id", ""));
                try (InputStream in = getContext().getContentResolver().openInputStream(doc)) {
                    if (in == null) throw new IOException("Couldn't open " + name);
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    JSObject ret = new JSObject();
                    ret.put("text", new String(out.toByteArray(), StandardCharsets.UTF_8));
                    ret.put("stale", size != null && !size.isEmpty() && !size.equals(String.valueOf(out.size())));
                    call.resolve(ret);
                }
            } catch (SecurityException e) {
                call.reject("GrandJob no longer has access to that folder.", "NO_ACCESS", e);
            } catch (Exception e) {
                call.reject(describe(e), "READ", e);
            }
        });
    }

    @PluginMethod
    public void canWrite(PluginCall call) {
        String target = call.getString("uri", "");
        boolean ok = false;
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().toString().equals(target) && p.isWritePermission()) {
                ok = true;
                break;
            }
        }
        JSObject ret = new JSObject();
        ret.put("canWrite", ok);
        call.resolve(ret);
    }

    // ---------------------------------------------------------------- helpers

    private static final long LIST_WAIT_MS = 20_000;

    /**
     * Files (not folders) directly inside a chosen folder: {document id, name, "modified:size", size}.
     * Cloud apps often answer with what they remember while they fetch the real list, so ask for
     * fresh contents and wait until they say they're done (or take what there is after 20 seconds).
     */
    private List<String[]> children(Uri tree, boolean fresh) throws IOException {
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] cols = {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_SIZE,
        };
        if (fresh) try {
            getContext().getContentResolver().refresh(kids, null, null);
        } catch (Exception ignored) { // not every app supports it
        }
        long until = System.currentTimeMillis() + LIST_WAIT_MS;
        while (true) {
            List<String[]> out = new ArrayList<>();
            boolean loading;
            String error;
            try (Cursor c = getContext().getContentResolver().query(kids, cols, null, null, null)) {
                if (c == null) throw new IOException("Couldn't read that folder. Check it still exists.");
                Bundle extras = c.getExtras();
                loading = extras != null && extras.getBoolean(DocumentsContract.EXTRA_LOADING, false);
                error = extras != null ? extras.getString(DocumentsContract.EXTRA_ERROR) : null;
                readRows(c, out);
            }
            if (!loading || System.currentTimeMillis() >= until) {
                if (out.isEmpty() && error != null && !error.isEmpty()) throw new IOException(error);
                if (out.isEmpty() && loading) throw new IOException("The stock folder is taking too long to open. Check your signal and try again.");
                return out;
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Stopped while reading the folder.");
            }
        }
    }

    private static void readRows(Cursor c, List<String[]> out) {
        while (c.moveToNext()) {
            String name = c.getString(1);
            if (name == null || DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) continue;
            String size = c.isNull(4) ? "" : String.valueOf(c.getLong(4));
            // With neither a date nor a size it stays empty, and the file is read every time rather than missed.
            String modified = c.isNull(3) && size.isEmpty() ? "" : (c.isNull(3) ? "" : c.getLong(3)) + ":" + size;
            out.add(new String[]{c.getString(0), name, modified, size});
        }
    }

    private Uri pickedUri(ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) return null;
        return result.getData().getData();
    }

    private boolean persist(Uri uri) {
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    private JSObject describeUri(Uri uri, boolean persisted) {
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ret.put("persisted", persisted);
        String name = null;
        try {
            DocumentFile f = DocumentFile.fromSingleUri(getContext(), uri);
            if (f != null) name = f.getName();
        } catch (Exception ignored) {
        }
        ret.put("name", name != null ? name : "");
        ret.put("provider", uri.getAuthority() != null ? uri.getAuthority() : "");
        return ret;
    }

    private void copyFileToUri(File src, Uri dest) throws IOException {
        OutputStream os;
        try {
            os = getContext().getContentResolver().openOutputStream(dest, "wt");
        } catch (Exception e) {
            os = getContext().getContentResolver().openOutputStream(dest, "w");
        }
        if (os == null) throw new IOException("Could not open the destination file");
        try (InputStream in = new FileInputStream(src); OutputStream out = os) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        }
    }

    private static File fileFromPath(String path) {
        if (path.startsWith("file:")) return new File(Uri.parse(path).getPath());
        return new File(path);
    }

    private static InternetAddress[] addresses(JSArray arr) throws Exception {
        List<InternetAddress> out = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String s = arr.getString(i).trim();
                if (!s.isEmpty()) out.add(new InternetAddress(s, true));
            }
        }
        return out.toArray(new InternetAddress[0]);
    }

    private static String[] strings(JSArray arr) {
        List<String> out = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    String s = arr.getString(i).trim();
                    if (!s.isEmpty()) out.add(s);
                } catch (Exception ignored) {
                }
            }
        }
        return out.toArray(new String[0]);
    }

    private static String describe(Throwable e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        if (root instanceof UnknownHostException) return "Can't reach the email server. Check the server name and your signal.";
        if (root instanceof java.net.SocketTimeoutException) return "The email server took too long to answer. Check the port and security setting.";
        if (root instanceof java.net.ConnectException) return "The email server refused the connection. Check the port and security setting.";
        if (root instanceof javax.net.ssl.SSLException) return "Secure connection failed. Try the other security option (SSL/TLS or STARTTLS).";
        String m = e.getMessage();
        return m != null && !m.isEmpty() ? m : e.getClass().getSimpleName();
    }
}
