# Agent Note: 创意工坊公开版本下载

Status: implemented

## Problem

原站安装接口只写入原站账号的集成，独立 Core 无法获取含 Skill 附件的完整公开版本。

## Decision

Creative 提供已认证的固定发布版本 package 接口，返回版本、依赖及有摘要的附件。原站继续拥有发布与撤回，Core 自行预检并安装本机副本。

## Alternatives considered

直接调用原站安装会改变远程集成；共享数据库或文件路径会破坏独立服务边界。

## Consequences

下载限于公开且可安装的版本，不包含凭据、私有命令或服务路径。方案依赖全部可用才返回；附件与总包均有界。撤回不删除已下载副本。

## Verification

隔离测试覆盖版本固定、跨账号公开读取、撤回、Skill 附件与方案依赖；原站创意工坊 12 项测试通过，Core 与原站真实 HTTP/Chrome 联动通过；原站架构检查的既有素材库 session.info 违规另行记录。
