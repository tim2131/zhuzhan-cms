<?php

namespace Tests\Unit;

use App\Support\FileType;
use App\Support\Shared;
use Tests\TestCase;

/** 上傳檔案：依內容判斷格式，副檔名對不上或危險格式一律拒收 */
class FileTypeTest extends TestCase
{
    public function test_detects_and_rejects(): void
    {
        $png = hex2bin('89504e470d0a1a0a0000000d4948445200000002000000030806000000');
        $this->assertTrue(FileType::check($png, 'a.png')['ok']);
        $this->assertSame(['width' => 2, 'height' => 3], FileType::imageSize($png, 'image/png'));
        $this->assertFalse(FileType::check($png, 'a.html')['ok']);
        $this->assertFalse(FileType::check('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'a.svg')['ok']);
        $this->assertFalse(FileType::check('<?php system($_GET["c"]); ?>', 'a.jpg')['ok']);
        $this->assertFalse(FileType::check('<!doctype html><script>x</script>', 'a.txt')['ok']);
        $this->assertFalse(FileType::check('BM' . str_repeat("\0", 40), 'a.bmp')['ok']);
        $this->assertTrue(FileType::check("名稱,數量\n筆記本,3\n", 'list.csv')['ok']);
    }

    public function test_permissions_and_passwords(): void
    {
        $this->assertContains('permission.edit', Shared::rolePerms('super', null));
        $this->assertNotContains('permission.edit', Shared::rolePerms('user', ['user' => ['permission.edit']]));
        $this->assertNotEmpty(Shared::passwordProblems('password'));
        $this->assertSame([], Shared::passwordProblems('Correct-Horse-9'));
        $this->assertSame('這個代號保留給系統使用，請換一個', Shared::siteCodeProblem('admin'));
        $pw = Shared::generatePassword();
        $this->assertSame(16, strlen($pw));
        $this->assertSame([], Shared::passwordProblems($pw));
    }
}
