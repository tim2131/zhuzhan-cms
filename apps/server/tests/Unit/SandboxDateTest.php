<?php
namespace Tests\Unit;

use App\Services\Sandbox;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use ReflectionMethod;

/** 示範網站的藝術節永遠排在接下來的月份，不會變成過期的活動 */
final class SandboxDateTest extends TestCase
{
    public static function days(): array
    {
        return [
            ['2026-12-20', 2027, 1], // 跨年
            ['2027-01-05', 2027, 3], // 二月放不下三十天，直接到三月
            ['2027-02-28', 2027, 3],
            ['2027-03-01', 2027, 4],
            ['2027-11-30', 2027, 12],
        ];
    }

    #[DataProvider('days')]
    public function test_藝術節排在下個月(string $day, int $year, int $month): void
    {
        $map = (new ReflectionMethod(Sandbox::class, 'festival'))->invoke(null, strtotime($day . ' 04:00:00 UTC'));
        $html = strtr('<h2>2027 港町光影藝術節</h2><span class="zz-step-when">3/1–3/7</span><span>3/22–3/30</span>', $map);
        $this->assertSame("<h2>{$year} 港町光影藝術節</h2><span class=\"zz-step-when\">{$month}/1–{$month}/7</span><span>{$month}/22–{$month}/30</span>", $html);
    }
}
