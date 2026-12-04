<?php

/**
 * Loopback SMTP relay that refuses EHLO and accepts only HELO, so clients take the plaintext fallback; it logs every command the client sends.
 * Pass port 0 to bind an ephemeral port; the bound port is announced as "listening <port>", so parallel workers never collide.
 */
[, $port, $log] = $argv;

$server = stream_socket_server("tcp://127.0.0.1:{$port}", $errno, $errstr);
if ($server === false) {
    fwrite(STDERR, "cannot listen: {$errstr}\n");
    exit(1);
}
fwrite(STDOUT, 'listening '.substr(strrchr((string) stream_socket_get_name($server, false), ':'), 1)."\n");

while ($connection = @stream_socket_accept($server, 60)) {
    fwrite($connection, "220 plain relay ready\r\n");
    while (($line = fgets($connection)) !== false) {
        file_put_contents($log, $line, FILE_APPEND);
        $command = strtoupper(trim($line));
        if (str_starts_with($command, 'EHLO')) {
            fwrite($connection, "502 5.5.1 EHLO not supported\r\n");
        } elseif (str_starts_with($command, 'HELO')) {
            fwrite($connection, "250 plain relay\r\n");
        } elseif (str_starts_with($command, 'QUIT')) {
            fwrite($connection, "221 bye\r\n");
            break;
        } else {
            fwrite($connection, "250 ok\r\n");
        }
    }
    fclose($connection);
}
