# 相识时光

SillyTavern 扩展：魔法棒 → 相识时光，打开一个独立的整页界面。看看你和当前角色认识第几天、一共聊了多久、多少条消息多少字、聊过几天、最长连续几天、最常在几点聊，还有你们第一次说的话。

- 「一共聊了」从所有聊天记录的消息时间算出来，以前的聊天也算；两条消息隔 20 分钟以上算新的一次。
- 「真正陪着的时间」从装上插件那天起记录：开着这个角色的聊天、而且有在动，才算。
- 底部「所有角色」：按聊天时长给全部角色排名。

## 美化
右上角画笔 = 美化，月亮 = 日间 / 夜间，图片 = 把这一页存成图片。整页底色跟着美化走。

头像：在美化页最上面选「两个 / 只有角色 / 只有我 / 不要」，每套美化和存的图都跟着变。

内置 9 套：简约、定时短信、Ever After、Contrat、Aegis Log、Appels Manqués、Clive Christian、Glass Room、Hold Hands。

「导出这套」得到一个 json，可以改了再「导入美化」，或者发给别人。格式：

```json
{ "format": "xiangshi-skin", "name": "名字", "css": ".big{…}", "html": "<div class=\"big\">第 {{days}} 天</div>" }
```

能用的占位：{{char}} 角色名、{{user}} 你的名字、{{days}} 认识第几天、{{first}} 第一次聊天、{{firstDate}}、{{firstTime}}、{{last}} 上次、{{lastAgo}}、{{today}}、{{time}} 一共聊了、{{live}} 真正陪着、{{total}} 消息、{{me}}、{{ta}}、{{words}} 字数、{{activeDays}} 聊过几天、{{sessions}} 次数、{{streak}} 最长连续、{{topHour}} 最常几点、{{chats}}、{{firstTa}}、{{firstMe}}、{{avatars}} 按设置显示的头像、{{charAvatar}}、{{userAvatar}}、{{bars}} 24 小时柱状图。颜色变量：--bg --fg --mute --line --soft --acc，夜间外层会加 .xs-night。

只读聊天，不改任何聊天记录。

安装：扩展 → 安装扩展 → 填 https://github.com/chaiyawen978-dev/st-xiangshi
