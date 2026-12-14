<?php

namespace Tests\Unit;

use App\Support\Sanitizer;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** 內容淨化：常見的 XSS 繞過手法都要擋下，正常的編輯器內容要完整保留 */
class SanitizerTest extends TestCase
{
    public static function attacks(): array
    {
        return [
            'script' => ['<script>alert(1)</script><p>x</p>'],
            'event' => ['<img src="a.png" onerror="alert(1)">'],
            'javascript url' => ['<a href="javascript:alert(1)">x</a>'],
            'entity tab' => ['<a href="java&#x09;script:alert(1)">x</a>'],
            'mixed case' => ['<a href=" JaVaScRiPt:alert(1)">x</a>'],
            'protocol relative' => ['<a href="//evil.example">x</a>'],
            'data html' => ['<img src="data:text/html,<script>alert(1)</script>">'],
            'svg foreignObject' => ['<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>'],
            'noscript mXSS' => ['<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'],
            'math' => ['<math><mi xlink:href="javascript:alert(1)">x</mi></math>'],
            'iframe host' => ['<iframe src="https://evil.example/x"></iframe>'],
            'form action' => ['<form action="javascript:alert(1)"><button formaction="javascript:x">b</button></form>'],
            'style url' => ['<div style="background:url(javascript:alert(1))">x</div>'],
            'template' => ['<template><img src=x onerror=alert(1)></template>'],
        ];
    }

    #[DataProvider('attacks')]
    public function test_blocks_attack(string $html): void
    {
        $out = Sanitizer::html($html);
        $this->assertDoesNotMatchRegularExpression('/<script|onerror|javascript:|\/\/evil|data:text\/html|<iframe[^>]+src=/i', $out);
    }

    public function test_keeps_editor_markup(): void
    {
        $html = '<section data-zz-c="section" class="zz-section"><div data-zz="banner" data-props="{&quot;feed&quot;:12}"></div><a href="/visit" target="_blank">參觀</a><img src="/seed/a.jpg" alt="圖"><iframe src="https://www.youtube.com/embed/x"></iframe></section>';
        $out = Sanitizer::html($html);
        $this->assertStringContainsString('data-props="{&quot;feed&quot;:12}"', $out);
        $this->assertStringContainsString('rel="noopener noreferrer"', $out);
        $this->assertStringContainsString('src="https://www.youtube.com/embed/x"', $out);
        $this->assertStringContainsString('alt="圖"', $out);
    }

    public function test_css(): void
    {
        $css = Sanitizer::css('@import url(x.css); a{background:url("javascript:x")} b{behavior:url(x.htc); scroll-behavior:smooth} c{background:url(/seed/a.jpg)}');
        $this->assertStringNotContainsString('@import', $css);
        $this->assertStringNotContainsString('javascript', $css);
        $this->assertStringContainsString('scroll-behavior:smooth', $css);
        $this->assertStringContainsString('url(/seed/a.jpg)', $css);
    }

    public function test_plain_and_same(): void
    {
        $this->assertSame('A &amp; B x', Sanitizer::plain('A & B <b>x</b><script>y</script>'));
        $this->assertTrue(Sanitizer::same(['html' => '<p>a<br /></p>', 'css' => ''], ['html' => "<p>a<br></p>\n", 'css' => '']));
    }
}
