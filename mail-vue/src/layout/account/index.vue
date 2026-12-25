<template>
  <div class="account-box">
    <div class="head-opt">
      <Icon v-perm="'account:add'" class="icon add" icon="ion:add-outline" width="23" height="23" @click="add"/>
      <Icon class="icon refresh" icon="ion:reload" width="18" height="18" @click="refresh"/>
    </div>
    <el-scrollbar class="scrollbar" ref="scrollbarRef">
      <div v-infinite-scroll="getAccountList" :infinite-scroll-distance="600" :infinite-scroll-immediate="false">
        <el-card class="item" :class="itemBg(item.accountId)" v-for="(item, index) in accounts" :key="item.accountId"
                 @click="changeAccount(item)">
          <div class="account">
            {{ item.email }}
          </div>
          <div class="opt">
            <el-tooltip :content="$t(item.allReceive ? 'disableReceiveAll' : 'enableReceiveAll')"
                        placement="top" :show-after="80" :hide-after="0" :enterable="false">
              <button type="button" class="account-action" :class="{ 'receive-enabled': item.allReceive }"
                      :aria-label="$t(item.allReceive ? 'disableReceiveAll' : 'enableReceiveAll')"
                      :aria-pressed="Boolean(item.allReceive)" @click.stop="setAllReceive(item)">
                <Icon :icon="item.allReceive ? 'cloud-mail:inbox' : 'cloud-mail:mail'" width="20" height="20" aria-hidden="true"/>
              </button>
            </el-tooltip>
            <div class="settings" @click.stop>
              <el-tooltip :content="$t('copyAccount')" placement="top" :show-after="80" :hide-after="0" :enterable="false">
                <button type="button" class="account-action" :aria-label="$t('copyAccount')" @click="copyAccount(item.email)">
                  <Icon icon="cloud-mail:copy" width="20" height="20" aria-hidden="true"/>
                </button>
              </el-tooltip>
              <el-tooltip v-if="!showNullSetting(item)" :content="$t(hasPerm('email:send') ? 'renameAccount' : 'manageAccount')"
                          placement="top" :show-after="80" :hide-after="0" :enterable="false">
                <el-dropdown trigger="click">
                  <button type="button" class="account-action"
                          :aria-label="$t(hasPerm('email:send') ? 'renameAccount' : 'manageAccount')">
                    <Icon icon="cloud-mail:rename" width="20" height="20" aria-hidden="true"/>
                  </button>
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item v-if="hasPerm('email:send')" @click="openSetName(item)">{{ $t('rename') }}</el-dropdown-item>
                      <el-dropdown-item v-if="item.accountId !== userStore.user.account.accountId" @click="setAsTop(item, index)">{{ $t('pin') }}</el-dropdown-item>
                      <el-dropdown-item v-if="item.accountId !== userStore.user.account.accountId && hasPerm('account:delete')"
                                        @click="remove(item)">{{ $t('delete') }}
                      </el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </el-tooltip>
            </div>
          </div>
        </el-card>

        <!-- Initial Loading Skeleton -->
        <template v-if="loading">
          <el-skeleton v-for="i in skeletonRows" :key="i" animated>
            <template #template>
              <el-card class="item">
                <el-skeleton-item variant="p" style="width: 70%; height: 20px; margin-bottom: 25px"/>
                <div style="display: flex; justify-content: space-between">
                  <el-skeleton-item variant="text" style="width: 20px"/>
                  <el-skeleton-item variant="text" style="width: 20px"/>
                </div>
              </el-card>
            </template>
          </el-skeleton>
        </template>

        <!-- Follow Loading Skeleton -->
        <template v-if="accounts.length > 0 && !noLoading">
          <el-skeleton animated>
            <template #template>
              <el-card class="item">
                <el-skeleton-item variant="p" style="width: 70%; height: 20px; margin-bottom: 20px"/>
                <div style="display: flex; justify-content: space-between">
                  <el-skeleton-item variant="text" style="width: 20px"/>
                  <el-skeleton-item variant="text" style="width: 20px"/>
                </div>
              </el-card>
            </template>
          </el-skeleton>
        </template>

        <div class="noLoading" v-if="noLoading && accounts.length > 0">
          <div>{{ $t('noMoreData') }}</div>
        </div>
        <div class="empty" v-if="noLoading && accounts.length === 0">
          <el-empty :description="$t('noMessagesFound')"/>
        </div>
      </div>

    </el-scrollbar>
    <el-dialog v-model="showAdd" :title="$t('addAccount')" :close-on-click-modal="!addLoading"
               :close-on-press-escape="!addLoading" :show-close="!addLoading">
      <el-radio-group v-model="addMode" class="account-add-mode" :disabled="addLoading">
        <el-radio-button value="single">{{ $t('accountAddSingle') }}</el-radio-button>
        <el-radio-button value="batch">{{ $t('accountAddBatch') }}</el-radio-button>
      </el-radio-group>
      <div class="container">
        <el-input v-model="addForm.email" ref="addRef" type="text" :placeholder="$t(addMode === 'batch' ? 'accountBatchPrefix' : 'emailAccount')"
                  :disabled="addLoading" autocomplete="off">
          <template #append>
            <div @click.stop="openSelect">
              <el-select
                  ref="mySelect"
                  v-model="addForm.suffix"
                  :disabled="addLoading"
                  :placeholder="$t('select')"
                  class="select"
              >
                <el-option
                    v-for="item in domainList"
                    :key="item"
                    :label="item"
                    :value="item"
                />
              </el-select>
              <div>
                <span>{{ addForm.suffix }}</span>
                <Icon class="setting-icon" icon="mingcute:down-small-fill" width="20" height="20"/>
              </div>
            </div>
          </template>
        </el-input>
        <template v-if="addMode === 'batch'">
          <div class="batch-account-fields">
            <label>{{ $t('accountBatchStart') }}<el-input-number v-model="batchForm.start" :min="0" :max="99999999" :precision="0" controls-position="right" :disabled="addLoading" /></label>
            <label>{{ $t('accountBatchCount') }}<el-input-number v-model="batchForm.count" :min="1" :max="200" :precision="0" controls-position="right" :disabled="addLoading" /></label>
            <label>{{ $t('accountBatchDigits') }}<el-input-number v-model="batchForm.digits" :min="0" :max="8" :precision="0" controls-position="right" :disabled="addLoading" /></label>
          </div>
          <div class="batch-account-preview">
            <span>{{ $t('accountBatchPreview') }}</span>
            <strong>{{ batchPreview.first }}</strong>
            <strong v-if="batchForm.count > 1">{{ $t('to') }} {{ batchPreview.last }}</strong>
            <small>{{ $t('accountBatchHint') }}</small>
          </div>
        </template>
        <el-button class="btn" type="primary" @click="submit" :loading="addLoading"
        >{{ addMode === 'batch' ? $t('accountBatchCreate', {count:batchForm.count || 0}) : $t('add') }}
        </el-button>
      </div>
      <div
          class="add-email-turnstile"
          :class="verifyShow ? 'turnstile-show' : 'turnstile-hide'"
          :data-sitekey="settingStore.settings.siteKey"
          data-callback="onTurnstileSuccess"
          data-error-callback="onTurnstileError"
      >
        <span style="font-size: 12px;color: #F56C6C" v-if="botJsError">{{ $t('verifyModuleFailed') }}</span>
      </div>
    </el-dialog>
    <el-dialog v-model="setNameShow" :title="$t('changeUserName')">
      <div class="container">
        <el-input v-model="accountName" type="text" :placeholder="$t('username')" autocomplete="off">
        </el-input>
        <el-button class="btn" type="primary" @click="setName" :loading="setNameLoading"
        >{{ $t('save') }}
        </el-button>
      </div>
    </el-dialog>
  </div>
</template>
<script setup>
import {Icon} from "@iconify/vue";
import {computed, nextTick, reactive, ref, watch} from "vue";
import {
  accountList,
  accountAdd,
  accountAddBatch,
  accountDelete,
  accountSetName,
  accountSetAllReceive,
  accountSetAsTop
} from "@/request/account.js";
import {sleep} from "@/utils/time-utils.js"
import {isEmail} from "@/utils/verify-utils.js";
import {useSettingStore} from "@/store/setting.js";
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {useUserStore} from "@/store/user.js";
import {hasPerm} from "@/perm/perm.js"
import {useI18n} from "vue-i18n";
import {AccountAllReceiveEnum} from "@/enums/account-enum.js";

const {t} = useI18n();
const userStore = useUserStore();
const accountStore = useAccountStore();
const settingStore = useSettingStore();
const emailStore = useEmailStore();
const showAdd = ref(false)
const addLoading = ref(false);
const domainList = computed(() => settingStore.domainList)
const accounts = reactive([])
const noLoading = ref(false)
const loading = ref(false)
const followLoading = ref(false);
const verifyShow = ref(false)
const setNameShow = ref(false)
const setNameLoading = ref(false)
const accountName = ref(null)
const addRef = ref({})
const scrollbarRef = ref({})
let account = null
let turnstileId = null
const botJsError = ref(false)
let verifyToken = ''
let verifyErrorCount = 0
let first = true
let accountListRequest = 0
const addForm = reactive({
  email: '',
  suffix: settingStore.domainList[0]
})
const addMode = ref('single');
const batchForm = reactive({start:1, count:10, digits:3});
const batchPreview = computed(() => {
  const prefix = addForm.email.trim() || 'evan';
  const start = Number(batchForm.start) || 0;
  const count = Number(batchForm.count) || 1;
  const digits = Number(batchForm.digits) || 0;
  return {first:prefix + String(start).padStart(digits,'0') + (addForm.suffix || ''),
    last:prefix + String(start + count - 1).padStart(digits,'0') + (addForm.suffix || '')};
});
watch(addMode, mode => {
  if (mode === 'batch' && !addForm.email) addForm.email = userStore.user.email?.split('@')[0] || '';
});
let skeletonRows = 10
const queryParams = {
  size: 30
}

const mySelect = ref()

if (hasPerm('account:query')) {
  getAccountList()
}

watch(() => accountStore.changeUserAccountName, () => {
  accounts[0].name = accountStore.changeUserAccountName
})

watch(() => settingStore.domainList, (list) => {
  if (!addForm.suffix && list.length > 0) {
    addForm.suffix = list[0]
  }
}, {immediate: true})


const openSelect = () => {
  mySelect.value.toggleMenu()
}

window.onTurnstileError = (e) => {
  if (verifyErrorCount >= 4) {
    return
  }
  verifyErrorCount++
  console.warn('人机验加载失败', e)
  setTimeout(() => {
    nextTick(() => {
      if (!turnstileId) {
        turnstileId = window.turnstile.render('.add-email-turnstile')
      } else {
        window.turnstile.reset(turnstileId);
      }
    })
  }, 1500)
};

window.onTurnstileSuccess = (token) => {
  verifyToken = token;
};

function getSkeletonRows() {
  if (accounts.length > 20) return skeletonRows = 20
  if (accounts.length === 0) return skeletonRows = 1
  skeletonRows = accounts.length
}

function setName() {

  let name = accountName.value

  if (name === account.name) {
    setNameShow.value = false
    return
  }

  if (!name) {
    ElMessage({
      message: t('emptyUserNameMsg'),
      type: 'error',
      plain: true,
    })
    return;
  }

  setNameLoading.value = true
  accountSetName(account.accountId, name).then(() => {
    account.name = name
    setNameShow.value = false

    if (account.accountId === userStore.user.account.accountId) {
      userStore.user.name = name
    }

    ElMessage({
      message: t('saveSuccessMsg'),
      type: "success",
      plain: true
    })
  }).finally(() => {
    setNameLoading.value = false
  })
}

function openSetName(accountItem) {
  accountName.value = accountItem.name
  account = accountItem
  setNameShow.value = true
}

function setAllReceive(account) {
  let allReceiveAccount = accounts.find(account => account.allReceive === AccountAllReceiveEnum.ENABLED);
  if (allReceiveAccount && allReceiveAccount.accountId !== account.accountId) allReceiveAccount.allReceive = AccountAllReceiveEnum.DISABLED;
  account.allReceive = account.allReceive === AccountAllReceiveEnum.DISABLED ? AccountAllReceiveEnum.ENABLED : AccountAllReceiveEnum.DISABLED;
  accountSetAllReceive(account.accountId).catch(() => {
    account.allReceive = account.allReceive === AccountAllReceiveEnum.DISABLED ? AccountAllReceiveEnum.ENABLED : AccountAllReceiveEnum.DISABLED;
    if (allReceiveAccount) allReceiveAccount.allReceive = AccountAllReceiveEnum.ENABLED;
  }).then(() => {
    if (account.allReceive === AccountAllReceiveEnum.ENABLED) {
      ElMessage({
        message: t('setSuccess'),
        type: 'success',
        plain: true,
      })
    }
    changeAccount(account);
    emailStore.emailScroll?.refreshList();
    emailStore.sendScroll?.refreshList();
  })
}


function showNullSetting(item) {
  return !hasPerm('email:send') && !(item.accountId !== userStore.user.account.accountId && hasPerm('account:delete'))
}

function itemBg(accountId) {
  return accountStore.currentAccountId === accountId ? 'item-choose' : ''
}



function remove(account) {
  ElMessageBox.confirm(t('delConfirm', {msg: account.email}), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    accountDelete(account.accountId).then(() => {
      const index = accounts.findIndex(item => item.accountId === account.accountId);
      accounts.splice(index, 1);
      if (accounts.length < queryParams.size) {
        getAccountList()
      }
      ElMessage({
        message: t('delSuccessMsg'),
        type: 'success',
        plain: true,
      })
    })
  });
}

function refresh() {
  accountListRequest++;
  loading.value = false
  followLoading.value = false
  noLoading.value = false
  queryParams.accountId = 0
  queryParams.lastSort = null
  getSkeletonRows();
  scrollbarRef.value.setScrollTop(0)
  accounts.splice(0, accounts.length)
  getAccountList()
}

function changeAccount(account) {
  accountStore.currentAccountId = account.accountId
  accountStore.currentAccount = account
}

function add() {
  addForm.suffix = addForm.suffix || settingStore.domainList[0]
  if (addMode.value === 'batch' && !addForm.email) addForm.email = userStore.user.email?.split('@')[0] || '';
  showAdd.value = true
  setTimeout(() => {
    addRef.value.focus()
  }, 100)
}

function setAsTop(account, index) {
  accountSetAsTop(account.accountId).then(() => {
    ElMessage({
      message: t('setSuccess'),
      type: 'success',
      plain: true,
    })

    const [item] = accounts.splice(index, 1);
    accounts.splice(1, 0, item);

  });
}

async function copyAccount(account) {
  try {
    await navigator.clipboard.writeText(account);
    ElMessage({
      message: t('copySuccessMsg'),
      type: 'success',
      plain: true,
    })
  } catch (err) {
    console.error(`${t('copyFailMsg')}:`, err);
    ElMessage({
      message: t('copyFailMsg'),
      type: 'error',
      plain: true,
    })
  }
}

function getAccountList() {

  if (loading.value || followLoading.value || noLoading.value) return;

  if (accounts.length === 0) {
    loading.value = true
  } else {
    followLoading.value = true
  }

  const request = ++accountListRequest;
  let start = Date.now();

  const accountId = accounts.length > 0 ? accounts.at(-1).accountId : 0;
  const lastSort = accounts.length > 0 ? accounts.at(-1).sort : null;

  accountList(accountId, queryParams.size, lastSort).then(async list => {

    let end = Date.now();
    let duration = end - start;
    if (duration < 300) {
      await sleep(300 - duration)
    }

    if (request !== accountListRequest) return;

    if (list.length < queryParams.size) {
      noLoading.value = true
    }
    if (accounts.length === 0) {
      const selected = list.find(item => item.accountId === accountStore.currentAccountId);
      if (selected) accountStore.currentAccount = selected;
      else if (!accountStore.currentAccountId && list[0]) changeAccount(list[0]);
    }

    accounts.push(...list)

    loading.value = false
    followLoading.value = false
    first = false
  }).catch(() => {
    if (request !== accountListRequest) return;
    loading.value = false
    followLoading.value = false
  })
}


function ensureAddVerification() {
  if (!verifyToken && (verifyShow.value || settingStore.settings.addEmailVerify === 0 || (settingStore.settings.addEmailVerify === 2 && settingStore.settings.addVerifyOpen))) {
    if (!verifyShow.value) {
      verifyShow.value = true
      nextTick(() => {
        if (!turnstileId) {
          try {
            turnstileId = window.turnstile.render('.add-email-turnstile')
          } catch (e) {
            botJsError.value = true
            console.log('人机验证js加载失败')
          }
        } else {
          window.turnstile.reset(turnstileId)
        }
      })
    } else if (!botJsError.value) {
      ElMessage({
        message: t('botVerifyMsg'),
        type: "error",
        plain: true
      })
    }
    return false;
  }

  return true;
}

function submit() {
  if (addLoading.value) return;
  if (addMode.value === 'batch') return submitBatch();

  if (!addForm.email) {
    ElMessage({
      message: t('emptyEmailMsg'),
      type: "error",
      plain: true
    })
    return
  }

  if (addForm.email.length < settingStore.settings.minEmailPrefix) {
    ElMessage({
      message: t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}),
      type: 'error',
      plain: true,
    })
    return
  }

  if (!isEmail(addForm.email + addForm.suffix)) {
    ElMessage({
      message: t('notEmailMsg'),
      type: "error",
      plain: true
    })
    return
  }

  if (!ensureAddVerification()) return;

  addLoading.value = true
  accountAdd(addForm.email + addForm.suffix, verifyToken).then(account => {
    addLoading.value = false
    showAdd.value = false
    addForm.email = ''
    accounts.push(account)
    verifyToken = ''
    settingStore.settings.addVerifyOpen = account.addVerifyOpen
    ElMessage({
      message: t('addSuccessMsg'),
      type: "success",
      plain: true
    })
    verifyShow.value = false
    userStore.refreshUserInfo()
  }).catch(res => {
    if (res.code === 400) {
      verifyToken = ''
      if (turnstileId) {
        window.turnstile.reset(turnstileId)
      } else {
        nextTick(() => {
          turnstileId = window.turnstile.render('.add-email-turnstile')
        })
      }
      verifyShow.value = true
    }
    addLoading.value = false
  })
}
async function submitBatch() {
  const {start,count,digits} = batchForm;
  if (!addForm.email.trim() || !Number.isInteger(start) || !Number.isInteger(count) || !Number.isInteger(digits)
      || start < 0 || count < 1 || count > 200 || digits < 0 || digits > 8 || start + count - 1 > 99999999
      || !isEmail(batchPreview.value.first) || !isEmail(batchPreview.value.last)
      || batchPreview.value.last.indexOf('@') > 64) {
    ElMessage({message:t('accountBatchInvalid'),type:'warning',plain:true});
    return;
  }
  if (!ensureAddVerification()) return;
  addLoading.value = true;
  try {
    const result = await accountAddBatch({prefix:addForm.email.trim(),domain:addForm.suffix,
      start,count,digits,token:verifyToken});
    settingStore.settings.addVerifyOpen = result.addVerifyOpen;
    showAdd.value = false;
    addForm.email = '';
    verifyToken = '';
    verifyShow.value = false;
    if (result.created > 0) { refresh(); userStore.refreshUserInfo(); }
    ElMessage({message:t('accountBatchResult',result),type:result.created > 0 ? 'success' : 'info',plain:true,duration:5000});
  } catch (res) {
    if (res.code === 400) {
      verifyToken = '';
      verifyShow.value = false;
      ensureAddVerificationRequired();
    }
  } finally { addLoading.value = false; }
}

function ensureAddVerificationRequired() {
  verifyShow.value = true;
  nextTick(() => {
    try {
      if (turnstileId) window.turnstile.reset(turnstileId);
      else turnstileId = window.turnstile.render('.add-email-turnstile');
    } catch { botJsError.value = true; }
  });
}
</script>
<style>
path[fill="#ffdda1"] {
  fill: #ffdd7d;
}
</style>
<style scoped lang="scss">
.account-box {

  border-right: 1px solid var(--el-border-color) !important;
  background-color: var(--el-bg-color);
  height: 100%;
  overflow: hidden;

  .head-opt {
    display: flex;
    align-items: center;
    height: 38px;
    box-shadow: var(--header-actions-border);
    padding-left: 10px;
    padding-right: 10px;

    .icon {
      cursor: pointer;
    }

    .refresh {
      margin-left: 10px;
    }

    .add {
      margin-left: 2px;
    }

    .head-opt:not(.add) .refresh {
      margin-left: 5px;
    }
  }

  .scrollbar {
    width: 100%;
    height: calc(100% - 38px);
    overflow: auto;
    @media (max-width: 767px) {
      height: calc(100% - 98px);
    }

    .empty {
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100%;
    }

    .noLoading {
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 10px 0;
      color: var(--secondary-text-color);
    }
  }

  .btn {
    width: 100%;
    margin-top: 15px;
  }

  .item {
    background-color: var(--el-bg-color);
    border-radius: 8px;
    padding: 12px 10px;
    margin-bottom: 10px;
    margin-left: 10px;
    margin-right: 10px;
    cursor: pointer;

    .account {
      font-weight: 600;
      margin-bottom: 20px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .opt {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #888;

      .settings {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .account-action {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        border-radius: 5px;
        color: var(--el-text-color-secondary);
        cursor: pointer;

        &.receive-enabled {
          color: var(--mail-link-color);
        }

        &:focus-visible {
          outline: 2px solid var(--mail-link-color);
          outline-offset: 2px;
        }

        @media (hover: hover) {
          &:hover {
            color: var(--mail-link-color);
          }
        }
      }
    }

    :deep(.el-card__body) {
      padding: 0;
    }
  }

  .item:first-child {
    margin-top: 10px;
  }

  .item-choose {
    background: var(--choose-account-background);
  }
}


.setting-icon {
  position: relative;
  top: 6px;
}

:deep(.el-input-group__append) {
  padding: 0 !important;
  padding-left: 8px !important;
  background: var(--el-bg-color);
}

:deep(.el-dialog) {
  width: 400px !important;
  @media (max-width: 440px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

.account-add-mode { display: flex; margin-bottom: 16px; }
.batch-account-fields {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 16px;
  label { display: flex; flex-direction: column; gap: 7px; color: var(--el-text-color-secondary); font-size: 12px; }
  .el-input-number { width: 100%; }
}
.batch-account-preview {
  display: flex; flex-direction: column; gap: 5px; margin-top: 14px; padding: 11px 12px;
  border: 1px solid var(--el-border-color-lighter); border-radius: 7px; background: var(--el-fill-color-light);
  span, small { color: var(--el-text-color-secondary); font-size: 12px; }
  strong { color: var(--el-text-color-primary); font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
  small { margin-top: 3px; line-height: 1.5; }
}

.select {
  position: absolute;
  right: 30px;
  width: 100px;
  opacity: 0;
  pointer-events: none;
}

:deep(.el-pagination .el-select) {
  width: 100px;
  background: var(--el-bg-color);
}

.add-email-turnstile {
  margin-top: 15px;
}

.turnstile-show {
  opacity: 1;
}

.turnstile-hide {
  opacity: 0;
  pointer-events: none;
  position: fixed;
}

</style>
