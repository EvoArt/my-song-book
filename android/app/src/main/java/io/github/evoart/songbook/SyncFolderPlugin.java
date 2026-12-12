package io.github.evoart.songbook;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * One folder outside the app, chosen by the user, that Syncthing can see too. Android lets the app read what another app
 * puts there only if it goes through the system's folder chooser, which the web side cannot do. See
 * src/platform/folder.ts.
 */
@CapacitorPlugin(name = "SyncFolder")
public class SyncFolderPlugin extends Plugin {

    private static final int READ_WRITE = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_MIME_TYPE
    };

    /** Names to document ids, as of the last look. */
    private Map<String, String> ids = new HashMap<>();

    @PluginMethod
    public void choose(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(READ_WRITE | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        intent.putExtra(
            DocumentsContract.EXTRA_INITIAL_URI,
            DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Documents")
        );
        try {
            startActivityForResult(call, intent, "chosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no folder chooser.");
        }
    }

    @ActivityCallback
    private void chosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri tree = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        if (tree == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri old = tree();
        resolver().takePersistableUriPermission(tree, READ_WRITE);
        if (old != null && !old.equals(tree)) release(old);
        kept().edit().putString("tree", tree.toString()).apply();
        ids = new HashMap<>();
        current(call);
    }

    @PluginMethod
    public void current(PluginCall call) {
        JSObject out = new JSObject();
        Uri tree = tree();
        if (tree != null) {
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            try (Cursor c = resolver().query(root, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) out.put("name", c.getString(0));
            } catch (RuntimeException e) {
                // The folder has gone, or the memory card is out. Saying nothing is the answer.
            }
        }
        call.resolve(out);
    }

    @PluginMethod
    public void forget(PluginCall call) {
        Uri tree = tree();
        if (tree != null) release(tree);
        kept().edit().remove("tree").apply();
        ids = new HashMap<>();
        call.resolve();
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray files = new JSArray();
            Uri tree = needTree();
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Map<String, String> found = new HashMap<>();
            try (Cursor c = resolver().query(children, COLUMNS, null, null, null)) {
                if (c == null) throw new IOException("no answer");
                while (c.moveToNext()) {
                    if (Document.MIME_TYPE_DIR.equals(c.getString(4))) continue;
                    found.put(c.getString(1), c.getString(0));
                    files.put(describe(c));
                }
            }
            ids = found;
            JSObject out = new JSObject();
            out.put("files", files);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("The folder could not be read: " + e.getMessage());
        }
    }

    @PluginMethod
    public void copyOut(PluginCall call) {
        try {
            File folder = new File(getContext().getCacheDir(), "sync-in");
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no room");
            File to = new File(folder, "file");
            try (InputStream in = resolver().openInputStream(needDocument(call.getString("name"))); OutputStream out = new FileOutputStream(to)) {
                copy(in, out);
            }
            JSObject out = new JSObject();
            out.put("path", to.getAbsolutePath());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("The file could not be read: " + e.getMessage());
        }
    }

    @PluginMethod
    public void copyIn(PluginCall call) {
        String name = call.getString("name");
        try {
            File from = new File(getContext().getCacheDir(), call.getString("path"));
            Uri tree = needTree();
            Uri to;
            if (ids.containsKey(name)) {
                to = needDocument(name);
            } else {
                Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                // This type says nothing, so Android does not add an ending of its own to the name.
                to = DocumentsContract.createDocument(resolver(), root, "application/octet-stream", name);
                if (to == null) throw new IOException("it could not be made");
                ids.put(name, DocumentsContract.getDocumentId(to));
            }
            // "t" so that nothing is left of a longer file that was there before.
            try (InputStream in = new FileInputStream(from); OutputStream out = resolver().openOutputStream(to, "wt")) {
                copy(in, out);
            }
            try (Cursor c = resolver().query(to, COLUMNS, null, null, null)) {
                if (c == null || !c.moveToFirst()) throw new IOException("it is not there afterwards");
                call.resolve(describe(c));
            }
        } catch (Exception e) {
            call.reject("The file could not be saved: " + e.getMessage());
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("name");
        try {
            if (ids.containsKey(name)) DocumentsContract.deleteDocument(resolver(), needDocument(name));
            ids.remove(name);
            call.resolve();
        } catch (Exception e) {
            call.reject("The file could not be deleted: " + e.getMessage());
        }
    }

    private ContentResolver resolver() {
        return getContext().getContentResolver();
    }

    private SharedPreferences kept() {
        return getContext().getSharedPreferences("sync-folder", Context.MODE_PRIVATE);
    }

    /** Null if there is none, or the permission has been taken back. */
    private Uri tree() {
        String text = kept().getString("tree", null);
        if (text == null) return null;
        Uri tree = Uri.parse(text);
        for (UriPermission p : resolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) return tree;
        }
        return null;
    }

    private Uri needTree() throws IOException {
        Uri tree = tree();
        if (tree == null) throw new IOException("no folder has been chosen");
        return tree;
    }

    private Uri needDocument(String name) throws IOException {
        String id = ids.get(name);
        if (id == null) throw new IOException("there is no such file");
        return DocumentsContract.buildDocumentUriUsingTree(needTree(), id);
    }

    private void release(Uri tree) {
        try {
            resolver().releasePersistableUriPermission(tree, READ_WRITE);
        } catch (SecurityException e) {
            // It was not held any more.
        }
    }

    private static JSObject describe(Cursor c) {
        JSObject file = new JSObject();
        file.put("name", c.getString(1));
        file.put("size", c.getLong(2));
        file.put("modified", c.getLong(3));
        return file;
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        if (in == null || out == null) throw new IOException("it could not be opened");
        byte[] buffer = new byte[64 * 1024];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
    }
}
