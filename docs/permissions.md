# 權限矩陣

程式：`packages/shared/src/permissions.ts`（前後端共用）。後端用 `requireAction(...)` 把關，前端只用來決定要不要顯示按鈕。
「已核准」= 狀態為 `approved`。未登入、未註冊、待審核、被拒絕的使用者都只能用「訪客」那一欄。

| 動作（action）                            | 訪客 |  一般使用者  |     教師     |     管理員     |
| ----------------------------------------- | :--: | :----------: | :----------: | :------------: |
| `space.view` 瀏覽教室、平面圖、全景、3D   |  是  |      是      |      是      |       是       |
| `space.manage` 教室與樓層增刪改、上傳媒體 |      |              |              |       是       |
| `occupancy.view` 看教室占用               |      |      是      |      是      |       是       |
| `booking.create` 建立預約                 |      |      是      |      是      |       是       |
| `booking.viewOwn` 看自己的預約與紀錄      |      |      是      |      是      |       是       |
| 取消預約                                  |      | 自己的待審核 | 自己的待審核 | 待審核與已核准 |
| `booking.viewAll` 看所有預約              |      |              |              |       是       |
| `booking.review` 核准、退件               |      |              |              |       是       |
| `booking.handover` 註記借出、歸還         |      |              |              |       是       |
| `item.manage` 物品增刪改                  |      |              |              |       是       |
| `course.view` 看排課週曆                  |      |      是      |      是      |       是       |
| `course.create` 建立課程                  |      |              |      是      |       是       |
| 修改、刪除課程與時段                      |      |              |   自己的課   |      全部      |
| `course.manageAll` 指派教師、改任何課     |      |              |              |       是       |
| `course.viewConflicts` 衝突清單           |      |              |              |       是       |
| `user.manage` 帳號審核、改角色            |      |              |              |       是       |

逐筆判斷的規則（不是單純看角色）：

- `canEditCourse(actor, course)`：管理員全部可以；教師只能改 `teacher_id` 是自己的課。
- `canCancelBooking(actor, booking)`：見上表「取消預約」。

## 切換檢視身分

管理員可以從右上角選單（手機在選單面板）切換成教師、一般使用者或訪客，用那個身分看網站，畫面上方會一直顯示「正在以某身分檢視」與「回到管理員」按鈕。

- 只影響目前這個瀏覽器，帳號本身的角色不變；登出或重新登入就回到管理員。
- 後端在 session middleware 把 `c.var.user` 換成切換後的身分（教師、一般使用者沿用本人的 id；訪客是 `null`），所以所有權限判斷都照切換後的身分。實際帳號在 `c.var.realUser`。
- API：`PUT /api/auth/view-as`，`{ as: "teacher" | "user" | "guest" | null }`，只有實際角色是管理員的帳號能呼叫。`GET /api/auth/me` 多回傳 `viewAs`。
