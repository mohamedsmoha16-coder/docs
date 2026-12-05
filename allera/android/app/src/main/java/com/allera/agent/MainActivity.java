package com.allera.agent;

import android.os.Bundle;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {

    private AIManager ai;
    private EditText input;
    private TextView output;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        ai = new AIManager(this, "");
        input = findViewById(R.id.input);
        output = findViewById(R.id.output);
        Button send = findViewById(R.id.send);
        send.setOnClickListener(v -> onSend());
    }

    private void onSend() {
        final String msg = input.getText().toString().trim();
        if (msg.isEmpty()) return;
        input.setText("");
        append("> " + msg);
        AIManager.ResponseCallback cb = new AIManager.ResponseCallback() {
            @Override public void onStatus(String s) { runOnUiThread(() -> append(s)); }
            @Override public void onToolResult(String n, String c) { runOnUiThread(() -> append("[" + n + "]\n" + c)); }
            @Override public void onResponse(String t) { runOnUiThread(() -> append(t)); }
            @Override public void onError(String e) { runOnUiThread(() -> append("⚠️ " + e)); }
        };
        if (!ai.handleExecuteCommand(msg, cb)) {
            append("هذا البناء يقبل أوامر /execute فقط. المحادثة العامة غير مربوطة بعد.");
        }
    }

    private void append(String line) {
        output.append(line + "\n\n");
    }
}
