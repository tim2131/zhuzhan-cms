<?php

namespace Tests\Unit;

use App\Support\Ip;
use Illuminate\Http\Request;
use Tests\TestCase;

/** 訪客 IP：只有帶正確簽章（共用密鑰算出、綁定 IP、2 分鐘內）的轉送請求，才採信它提供的 IP（防止偽造 IP 繞過限流） */
class IpTest extends TestCase
{
    public function test_edge_secret(): void
    {
        config(['zz.edge_secret' => 'edge-secret-for-test-0123456789', 'zz.client_ip_headers' => []]);
        $mk = fn (array $h) => Request::create('/api/session', 'GET', server: ['REMOTE_ADDR' => '10.0.0.5'] + collect($h)->mapWithKeys(fn ($v, $k) => ['HTTP_' . strtoupper(str_replace('-', '_', $k)) => $v])->all());
        $S = 'edge-secret-for-test-0123456789';
        $sig = fn (string $ip, ?int $ts = null, string $key = 'edge-secret-for-test-0123456789') => ($ts ??= time()) . '.' . hash_hmac('sha256', $ts . '|' . $ip, $key);
        $this->assertSame('203.0.113.9', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-sig' => $sig('203.0.113.9')])));
        // 簽錯密鑰、換了 IP（重複利用別人的簽章）、過期、舊版直接送密鑰：都不採信
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-sig' => $sig('203.0.113.9', null, 'wrong')])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '198.51.100.7', 'x-zz-edge-sig' => $sig('203.0.113.9')])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-sig' => $sig('203.0.113.9', time() - 600)])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-secret' => $S])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9'])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => 'not-an-ip', 'x-zz-edge-sig' => $sig('not-an-ip')])));
        $this->assertSame('203.0.113.x', Ip::mask('203.0.113.9'));
    }
}
