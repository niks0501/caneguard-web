<?php

namespace Tests\Support;

/** Points a configured SMTP mailer at tests/Support/fake_smtp_mailbox.py, a local STARTTLS mailbox that stores, and relays, nothing. */
trait FakeSmtpMailbox
{
    /** @var resource|null */
    private $fakeMailboxProcess = null;

    private string $fakeMailboxDir = '';

    private ?string $previousCaFile = null;

    private bool $caFileChanged = false;

    /**
     * One throwaway RSA-2048 certificate per test class and process (a static on a
     * trait is per using class). Strict TLS verification still trusts it explicitly;
     * only the repeated `openssl req` keygen is skipped.
     *
     * @var array{dir: string, cert: string, key: string}|null
     */
    private static ?array $fakeMailboxCredentials = null;

    /** @return list<string> The SMTP envelope recipients the fake mailbox recorded for a stored message. */
    private function fakeMailboxEnvelopeRecipients(string $path): array
    {
        preg_match('/^X-Fake-Envelope-To: ([^\r\n]*)/m', (string) file_get_contents($path), $match);

        return array_map(fn (string $recipient): string => trim($recipient, ' <>'), explode(',', $match[1] ?? ''));
    }

    private function stopFakeMailbox(): void
    {
        if (is_resource($this->fakeMailboxProcess)) {
            proc_terminate($this->fakeMailboxProcess);
            proc_close($this->fakeMailboxProcess);
        }
        if ($this->caFileChanged) {
            putenv($this->previousCaFile === null ? 'SSL_CERT_FILE' : 'SSL_CERT_FILE='.$this->previousCaFile);
            $this->caFileChanged = false;
        }
        if ($this->fakeMailboxDir !== '') {
            array_map('unlink', glob($this->fakeMailboxDir.'/*') ?: []);
            @rmdir($this->fakeMailboxDir);
        }
    }

    /** @return list<string> */
    private function fakeMailboxMessages(): array
    {
        return glob($this->fakeMailboxDir.'/*.eml') ?: [];
    }

    private function startFakeMailbox(string $mailer): int
    {
        $missing = array_filter(['openssl', 'python3'], fn (string $tool): bool => trim((string) shell_exec('command -v '.escapeshellarg($tool))) === '');
        if (! function_exists('proc_open') || $missing !== []) {
            $this->markTestSkipped('openssl and python3 are required for the fake mailbox.');
        }
        $this->fakeMailboxDir = sys_get_temp_dir().'/caneguard-fake-mailbox-'.bin2hex(random_bytes(4));
        mkdir($this->fakeMailboxDir, 0700);
        ['cert' => $cert, 'key' => $key] = $this->fakeMailboxCredentials();

        // Port 0: the mailbox binds an ephemeral port itself and announces it, so
        // parallel workers cannot race for a probed-then-released port.
        $this->fakeMailboxProcess = proc_open(['python3', base_path('tests/Support/fake_smtp_mailbox.py'), '0', $cert, $key, $this->fakeMailboxDir],
            [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        $announcement = (string) fgets($pipes[1]);
        $this->assertMatchesRegularExpression('/^listening \d+\n$/', $announcement);
        $port = (int) substr($announcement, strlen('listening '));

        // Strict verification stays on: the generated certificate is trusted explicitly, never bypassed.
        $this->previousCaFile = getenv('SSL_CERT_FILE') ?: null;
        $this->caFileChanged = true;
        putenv('SSL_CERT_FILE='.$cert);
        config([
            "mail.mailers.{$mailer}.scheme" => 'smtp',
            "mail.mailers.{$mailer}.host" => 'localhost',
            "mail.mailers.{$mailer}.port" => $port,
            "mail.mailers.{$mailer}.username" => 'fake-user',
            "mail.mailers.{$mailer}.password" => 'fake-pass',
            "mail.mailers.{$mailer}.require_tls" => true,
            'mail.from.address' => 'reports@example.test',
        ]);
        app('mail.manager')->forgetMailers();

        return $port;
    }

    /** @return array{dir: string, cert: string, key: string} */
    private function fakeMailboxCredentials(): array
    {
        if (self::$fakeMailboxCredentials !== null) {
            return self::$fakeMailboxCredentials;
        }

        $dir = sprintf('%s/caneguard-fake-mailbox-keys-%s-%d-%s', sys_get_temp_dir(), $_SERVER['TEST_TOKEN'] ?? '0', getmypid(), bin2hex(random_bytes(4)));
        mkdir($dir, 0700);
        $cert = $dir.'/cert.pem';
        $key = $dir.'/key.pem';
        register_shutdown_function(static function () use ($cert, $key, $dir): void {
            @unlink($cert);
            @unlink($key);
            @rmdir($dir);
        });
        exec(sprintf('openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout %s -out %s 2>&1',
            escapeshellarg($key), escapeshellarg($cert)), $out, $code);
        $this->assertSame(0, $code, implode("\n", $out));

        return self::$fakeMailboxCredentials = ['dir' => $dir, 'cert' => $cert, 'key' => $key];
    }

    /** A loopback port with nothing listening on it (only for "connection refused" cases; never to start a server on). */
    private function unusedPort(): int
    {
        $probe = stream_socket_server('tcp://127.0.0.1:0');
        $port = (int) substr(strrchr((string) stream_socket_get_name($probe, false), ':'), 1);
        fclose($probe);

        return $port;
    }
}
