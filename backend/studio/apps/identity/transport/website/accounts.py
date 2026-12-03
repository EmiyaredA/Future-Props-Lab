from __future__ import annotations

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse

from studio.apps.identity.credentials.local_login import complete_local_login
from studio.apps.identity.credentials.operations import (
    AccountError,
    account_directory,
    change_password,
    complete_login,
    complete_logout,
    create_api_key,
    delete_api_key,
    list_active_sessions,
    list_api_keys,
    load_current_auth,
    reauthenticate,
    renew_api_key,
    reveal_api_key,
    revoke_api_key,
    revoke_other_sessions,
    revoke_session,
)
from studio.apps.identity.profile import (
    apply_avatar,
    avatar_path,
    avatar_preview,
    delete_avatar,
    stage_avatar,
    update_profile,
)
from studio.apps.identity.transport.website.auth import (
    _audit_response,
    _browser_auth,
    _clear_cookies,
    _key_out,
    _login_out,
    _set_cookies,
    _user_out,
)
from studio.assembly.http_dependencies import SessionDep, client_ip
from studio.assembly.identity_http import session_policy
from studio.contracts.identity.accounts import (
    AccountAvatarDeleteIn,
    AccountDirectoryOut,
    AccountProfilePatchIn,
    AccountSessionListOut,
    AccountSessionOut,
    ApiKeyCreatedOut,
    ApiKeyCreateIn,
    ApiKeyOut,
    ApiKeySecretOut,
    AuthMeOut,
    ChangePasswordIn,
    CurrentUserOut,
    DeleteApiKeyIn,
    LoginIn,
    ReauthIn,
    RenewApiKeyIn,
    RevokeApiKeyIn,
    SecurityAuditListOut,
)
from studio.runtime.files.image_sizes import ThumbnailSize
from studio.runtime.files.raster import RasterPreviewError

router = APIRouter(tags=["accounts"])


@router.post("/auth/local-login", response_model=AuthMeOut)
async def local_login(request: Request, response: Response, session: SessionDep):
    origin = getattr(request.state, "local_login_origin", None)
    if not origin or session_policy(request).purpose != "studio":
        raise HTTPException(404, detail="Not Found")
    if (
        request.headers.get("origin") != origin
        or request.headers.get("sec-fetch-site") not in {None, "same-origin"}
        or request.headers.get("content-type", "").split(";", 1)[0].strip() != "application/json"
        or "authorization" in request.headers
    ):
        raise HTTPException(403, detail="local_login_origin_required")
    ip = client_ip(request)
    if not request.app.state.auth_attempts.allow(f"local-login:{ip}", 30):
        raise HTTPException(429, detail={"code": "login_rate_limited", "message": "请稍后重试"})
    try:
        user, auth_session, token, csrf = await complete_local_login(
            session, client_ip=ip, user_agent=request.headers.get("User-Agent", "")
        )
    except AccountError as error:
        if error.code != "local_owner_unavailable":
            raise
        raise HTTPException(
            409,
            detail={
                "code": error.code,
                "message": "本地进入需要唯一且已完成密码设置的活动管理员，请使用账号密码登录。",
            },
        ) from None
    _set_cookies(
        response,
        token,
        csrf,
        session_policy(request),
        secure=request.app.state.settings.auth_cookie_secure,
    )
    response.headers["Cache-Control"] = "no-store"
    pending = await request.app.state.account_storage_check(session)
    return _login_out(
        user,
        auth_session,
        maintenance=pending or getattr(request.app.state, "storage_upgrade_required", False),
    )


@router.post("/auth/login", response_model=AuthMeOut)
async def login(request: Request, response: Response, session: SessionDep, body: LoginIn):
    ip = client_ip(request)
    normalized = body.username.strip().lower()
    ip_key = f"login:ip:{ip}"
    user_key = f"login:user:{ip}:{normalized}"
    if not request.app.state.auth_attempts.allow(
        ip_key, 30
    ) or not request.app.state.auth_attempts.allow(user_key, 5):
        raise HTTPException(429, detail={"code": "login_rate_limited", "message": "请稍后重试"})
    result = await complete_login(
        session,
        username=body.username,
        password=body.password,
        client_ip=ip,
        user_agent=request.headers.get("User-Agent", ""),
        purpose=session_policy(request).purpose,
    )
    if result is None:
        raise HTTPException(
            401,
            detail={"code": "invalid_credentials", "message": "用户名或密码错误"},
        )
    user, auth_session, token, csrf = result
    request.app.state.auth_attempts.clear(ip_key, user_key)
    _set_cookies(
        response,
        token,
        csrf,
        session_policy(request),
        secure=request.app.state.settings.auth_cookie_secure,
    )
    pending = await request.app.state.account_storage_check(session)
    return _login_out(
        user,
        auth_session,
        maintenance=pending or getattr(request.app.state, "storage_upgrade_required", False),
    )


@router.get("/auth/me", response_model=AuthMeOut)
async def me(request: Request, session: SessionDep):
    principal = await _browser_auth(request, session, forced=True)
    user, auth_session = await load_current_auth(session, principal)
    return AuthMeOut(
        storage_upgrade_required=getattr(request.app.state, "storage_upgrade_required", False),
        user=_user_out(user),
        permission_keys=sorted(principal.permission_keys),
        must_change_password=user.must_change_password,
        session_expires_at=auth_session.absolute_expires_at if auth_session else None,
    )


@router.post("/auth/reauth", status_code=204)
async def reauth(request: Request, session: SessionDep, body: ReauthIn):
    principal = await _browser_auth(request, session, forced=True)
    ip = client_ip(request)
    if not request.app.state.auth_attempts.allow(
        f"reauth:ip:{ip}", 30
    ) or not request.app.state.auth_attempts.allow(f"reauth:user:{ip}:{principal.user_id}", 5):
        raise HTTPException(429, detail={"code": "login_rate_limited"})
    if not await reauthenticate(session, principal, password=body.password, client_ip=ip):
        raise HTTPException(401, detail={"code": "invalid_credentials", "message": "密码不正确"})
    return Response(status_code=204)


@router.post("/auth/change-password", status_code=204)
async def change_current_password(
    request: Request, response: Response, session: SessionDep, body: ChangePasswordIn
):
    principal = await _browser_auth(request, session, forced=True)
    try:
        token, csrf = await change_password(
            session,
            principal,
            current_password=body.current_password,
            new_password=body.new_password,
            client_ip=client_ip(request),
        )
    except (AccountError, ValueError) as exc:
        code = exc.code if isinstance(exc, AccountError) else "password_rejected"
        raise HTTPException(422, detail={"code": code, "message": str(exc)}) from exc
    _set_cookies(
        response,
        token,
        csrf,
        session_policy(request),
        secure=request.app.state.settings.auth_cookie_secure,
    )
    response.status_code = 204
    return response


@router.post("/auth/logout", status_code=204)
async def logout(request: Request, response: Response, session: SessionDep):
    principal = await _browser_auth(request, session, forced=True)
    await complete_logout(session, principal, client_ip=client_ip(request))
    _clear_cookies(
        response, session_policy(request), secure=request.app.state.settings.auth_cookie_secure
    )
    response.status_code = 204
    return response


@router.patch("/account/profile", response_model=CurrentUserOut)
async def patch_profile(request: Request, session: SessionDep, body: AccountProfilePatchIn):
    principal = await _browser_auth(request, session)
    try:
        user = await update_profile(
            session,
            user_id=principal.user_id,
            display_name=body.display_name,
            email=body.email,
            expected_revision=body.expected_revision,
            client_ip=client_ip(request),
        )
    except AccountError as exc:
        raise HTTPException(
            409 if exc.code.endswith("conflict") else 422, detail={"code": exc.code}
        ) from exc
    return _user_out(user)


@router.get("/account/profile", response_model=CurrentUserOut)
async def get_profile(request: Request, session: SessionDep):
    principal = await _browser_auth(request, session)
    user, _auth_session = await load_current_auth(session, principal)
    return _user_out(user)


@router.get("/account/profile/avatar", response_class=FileResponse)
async def get_avatar(request: Request, session: SessionDep, size: ThumbnailSize | None = None):
    principal = await _browser_auth(request, session)
    user, _auth_session = await load_current_auth(session, principal)
    try:
        path = (
            await avatar_preview(
                user,
                size,
                settings=request.app.state.settings,
                previews=request.app.state.avatar_previews,
            )
            if size is not None
            else avatar_path(user, settings=request.app.state.settings)
        )
    except RasterPreviewError as exc:
        raise HTTPException(422, detail={"code": exc.code, "message": str(exc)}) from None
    if path is None or not path.is_file():
        raise HTTPException(404, detail={"code": "profile_avatar_not_found"})
    return FileResponse(
        path,
        media_type="image/webp" if size is not None else user.avatar_content_type,
        headers={
            "Cache-Control": "private, no-store",
            "ETag": f'"{user.avatar_content_sha256}-{size or "original"}"',
        },
    )


@router.put("/account/profile/avatar", response_model=CurrentUserOut)
async def put_avatar(
    request: Request,
    session: SessionDep,
    file: UploadFile = File(...),
    expected_revision: int = Form(..., ge=0),
):
    principal = await _browser_auth(request, session)
    staged = None
    try:
        staged = await stage_avatar(file, settings=request.app.state.settings)
        user = await apply_avatar(
            session,
            settings=request.app.state.settings,
            user_id=principal.user_id,
            staged=staged,
            expected_revision=expected_revision,
            client_ip=client_ip(request),
        )
    except AccountError as exc:
        if staged:
            staged.path.unlink(missing_ok=True)
        raise HTTPException(
            409 if exc.code == "revision_conflict" else 422,
            detail={"code": exc.code},
        ) from exc
    finally:
        await file.close()
    return _user_out(user)


@router.delete("/account/profile/avatar", response_model=CurrentUserOut)
async def remove_avatar(request: Request, session: SessionDep, body: AccountAvatarDeleteIn):
    principal = await _browser_auth(request, session)
    try:
        user = await delete_avatar(
            session,
            settings=request.app.state.settings,
            user_id=principal.user_id,
            expected_revision=body.expected_revision,
            client_ip=client_ip(request),
        )
    except AccountError as exc:
        raise HTTPException(
            409 if exc.code == "revision_conflict" else 422,
            detail={"code": exc.code},
        ) from exc
    return _user_out(user)


@router.get("/account/sessions", response_model=AccountSessionListOut)
async def sessions(request: Request, session: SessionDep):
    principal = await _browser_auth(request, session)
    rows = await list_active_sessions(session, principal)
    items = [
        AccountSessionOut(
            id=row.id,
            created_at=row.created_at,
            last_seen_at=row.last_seen_at,
            idle_expires_at=row.idle_expires_at,
            absolute_expires_at=row.absolute_expires_at,
            client_ip=row.client_ip,
            user_agent=row.user_agent,
            is_current=row.id == principal.session_id,
        )
        for row in rows
    ]
    return AccountSessionListOut(items=items, total=len(items))


@router.delete("/account/sessions/{session_id}", status_code=204)
async def delete_session(session_id: str, request: Request, session: SessionDep):
    principal = await _browser_auth(request, session)
    if not await revoke_session(
        session, principal, session_id=session_id, client_ip=client_ip(request)
    ):
        raise HTTPException(404, detail={"code": "session_not_found"})
    return Response(status_code=204)


@router.post("/account/sessions/revoke-others")
async def delete_other_sessions(request: Request, session: SessionDep):
    principal = await _browser_auth(request, session)
    count = await revoke_other_sessions(session, principal, client_ip=client_ip(request))
    return {"revoked": count}


@router.get("/account/api-keys", response_model=list[ApiKeyOut])
async def api_keys(request: Request, session: SessionDep):
    principal = await _browser_auth(request, session)
    return [_key_out(row) for row in await list_api_keys(session, principal)]


@router.post("/account/api-keys", response_model=ApiKeyCreatedOut, status_code=201)
async def add_api_key(
    request: Request, response: Response, session: SessionDep, body: ApiKeyCreateIn
):
    principal = await _browser_auth(request, session)
    key, secret = await create_api_key(
        session,
        principal,
        name=body.name,
        scopes=list(body.scopes),
        expires_in_days=body.expires_in_days,
        client_ip=client_ip(request),
        encrypt=request.app.state.management_api_key_cipher.encrypt,
    )
    response.headers["Cache-Control"] = "no-store"
    return ApiKeyCreatedOut(api_key=_key_out(key), secret=secret)


@router.post("/account/api-keys/{key_id}/secret", response_model=ApiKeySecretOut)
async def reveal_api_key_secret(
    key_id: str, request: Request, response: Response, session: SessionDep
):
    principal = await _browser_auth(request, session)
    secret = await reveal_api_key(
        session,
        principal,
        key_id=key_id,
        client_ip=client_ip(request),
        decrypt=request.app.state.management_api_key_cipher.decrypt,
    )
    response.headers["Cache-Control"] = "no-store"
    return ApiKeySecretOut(secret=secret)


@router.post("/account/api-keys/{key_id}/revoke", response_model=ApiKeyOut)
async def remove_api_key(key_id: str, request: Request, session: SessionDep, body: RevokeApiKeyIn):
    principal = await _browser_auth(request, session)
    key = await revoke_api_key(
        session,
        principal,
        key_id=key_id,
        expected_revision=body.expected_revision,
        client_ip=client_ip(request),
    )
    return _key_out(key)


@router.post("/account/api-keys/{key_id}/renew", response_model=ApiKeyOut)
async def renew_api_key_expiration(
    key_id: str,
    request: Request,
    session: SessionDep,
    body: RenewApiKeyIn,
):
    principal = await _browser_auth(request, session)
    key = await renew_api_key(
        session,
        principal,
        key_id=key_id,
        expected_revision=body.expected_revision,
        expires_in_days=body.expires_in_days,
        client_ip=client_ip(request),
    )
    return _key_out(key)


@router.delete("/account/api-keys/{key_id}", status_code=204)
async def delete_api_key_record(
    key_id: str,
    request: Request,
    session: SessionDep,
    body: DeleteApiKeyIn,
):
    principal = await _browser_auth(request, session)
    await delete_api_key(
        session,
        principal,
        key_id=key_id,
        expected_revision=body.expected_revision,
        client_ip=client_ip(request),
    )


@router.get("/account/security-events", response_model=SecurityAuditListOut)
async def own_audit(
    request: Request,
    session: SessionDep,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    event_type: str = Query("", max_length=64),
    outcome: str = Query("", max_length=16),
):
    principal = await _browser_auth(request, session)
    return await _audit_response(
        session,
        principal,
        platform=False,
        page=page,
        page_size=page_size,
        event_type=event_type,
        outcome=outcome,
    )


@router.get("/account/directory", response_model=AccountDirectoryOut)
async def directory(
    request: Request,
    session: SessionDep,
    q: str = Query("", max_length=120),
    limit: int = Query(100, ge=1, le=100),
):
    await _browser_auth(request, session)
    return await account_directory(session, q, limit)
