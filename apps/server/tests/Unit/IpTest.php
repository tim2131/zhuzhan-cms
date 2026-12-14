<?php

namespace Tests\Unit;

use App\Support\Ip;
use Illuminate\Http\Request;
use Tests\TestCase;

/** 訪客 IP：只有帶對共用密鑰的轉送請求，才採信它提供的 IP（防止偽造 IP 繞過限流） */
class IpTest extends TestCase
{
    public function test_edge_secret(): void
    {
        config(['zz.edge_secret' => 'edge-secret-for-test-0123456789', 'zz.client_ip_headers' => []]);
        $mk = fn (array $h) => Request::create('/api/session', 'GET', server: ['REMOTE_ADDR' => '10.0.0.5'] + collect($h)->mapWithKeys(fn ($v, $k) => ['HTTP_' . strtoupper(str_replace('-', '_', $k)) => $v])->all());
        $this->assertSame('203.0.113.9', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-secret' => 'edge-secret-for-test-0123456789'])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9', 'x-zz-edge-secret' => 'wrong'])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => '203.0.113.9'])));
        $this->assertSame('10.0.0.5', Ip::client($mk(['x-zz-client-ip' => 'not-an-ip', 'x-zz-edge-secret' => 'edge-secret-for-test-0123456789'])));
        $this->assertSame('203.0.113.x', Ip::mask('203.0.113.9'));
    }
}
