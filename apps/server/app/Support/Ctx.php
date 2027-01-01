<?php
namespace App\Support;

use Symfony\Component\HttpFoundation\Cookie;

/**
 * 這次請求的狀態：訪客沙盒、登入者、目前操作的站台與權限，以及要回寫的 cookie。
 * 以 scoped 方式註冊在容器裡，每個請求一份。
 */
final class Ctx
{
    /** @var array{id:string,lastSeen:int,expires:?int,permanent:bool}|null */
    public ?array $sandbox = null;
    /** @var array{id:int,account:string,name:string,email:string,role:string,homeSiteId:int,mustChange:bool}|null */
    public ?array $user = null;
    /** @var array{id:int,code:string,name:string,isMain:bool,status:string,settings:array}|null */
    public ?array $site = null;
    /** @var array<string,true> */
    public array $perms = [];
    /** @var Cookie[] */
    public array $cookies = [];
    public bool $sandboxCreated = false;
    /** 分頁指定的站台不存在或進不去（見 Auth::load） */
    public bool $siteGone = false;

    public static function get(): self { return app(self::class); }

    public function sbx(): string
    {
        if (!$this->sandbox) throw new ApiError(401, '示範環境已過期，請重新整理頁面', 'NO_SANDBOX');
        return $this->sandbox['id'];
    }

    public function has(string $perm): bool { return isset($this->perms[$perm]); }

    /** 任一權限符合即可 */
    public function need(string ...$perms): void
    {
        if (!$this->user) throw ApiError::unauthorized();
        foreach ($perms as $p) if ($this->has($p)) return;
        throw ApiError::forbidden();
    }

    public function uid(): int { return $this->user['id']; }
    public function siteId(): int { return $this->site['id']; }
}
