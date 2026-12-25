<template>
  <emailScroll paginated searchable ref="scroll"
               :cancel-success="cancelStar"
               :star-success="addStar"
               :getEmailList="getEmailList"
               :emailDelete="emailDelete"
               :star-add="starAdd"
               :star-cancel="starCancel"
               :time-sort="params.timeSort"
               :email-read="emailRead"
               :show-unread="true"
               actionLeft="4px"
               @jump="jumpContent"
               @refresh-before="refreshSearch"
  >
    <template #first>
      <Icon class="icon" @click="changeTimeSort" icon="material-symbols-light:timer-arrow-down-outline"
            v-if="params.timeSort === 0" width="28" height="28"/>
      <Icon class="icon" @click="changeTimeSort" icon="material-symbols-light:timer-arrow-up-outline" v-else
            width="28" height="28"/>
      <el-tooltip v-if="userStore.user.permKeys?.some(key => key === '*' || key === 'email:delete')" :content="clearingInbox ? '正在清理邮件及附件…' : '清空当前收件箱及附件'" :show-after="80">
        <button class="mail-clear-action" type="button" :disabled="clearingInbox || !accountStore.currentAccountId"
                :aria-busy="clearingInbox" aria-label="清空我的收件箱及附件" @click="clearInbox">
          <Icon :icon="clearingInbox ? 'ion:reload' : 'uiw:delete'" width="19" height="19" />
        </button>
      </el-tooltip>
    </template>
    <template #last>
      <mailSearch ref="searchInput" v-model="searchValue" @search="applyQuickSearch" />
    </template>
  </emailScroll>
</template>

<script setup>
import mailSearch from "@/components/mail-search/index.vue";
import {ElMessageBox} from 'element-plus';
import {useUserStore} from '@/store/user.js';
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {useSettingStore} from "@/store/setting.js";
import emailScroll from "@/components/email-scroll/index.vue"
import {emailList, emailDelete, emailLatest, emailRead, inboxClear} from "@/request/email.js";
import {starAdd, starCancel} from "@/request/star.js";
import {onUnmounted, defineOptions, h, onMounted, reactive, ref, watch} from "vue";
import {sleep} from "@/utils/time-utils.js";
import router from "@/router/index.js";
import {Icon} from "@iconify/vue";
import { useRoute } from 'vue-router'

defineOptions({
  name: 'email'
})

const route = useRoute();
const emailStore = useEmailStore();
const accountStore = useAccountStore();
const settingStore = useSettingStore();
const userStore = useUserStore();
const clearingInbox = ref(false);

async function clearInbox() {
  if (clearingInbox.value || !accountStore.currentAccountId) return;
  const accountId = accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive === 1 ? 1 : 0;
  const jobKey = `inbox-clear-job:${userStore.user.userId}:${accountId}`;
  let confirmation;
  try {
    confirmation = await ElMessageBox.prompt(
      (allReceive ? '将永久清空你自己的汇总收件箱' : '将永久清空当前邮箱 ' + accountStore.currentAccount.email + ' 的收件箱') +
      '，并删除不再被其他邮件引用的对应附件文件。不会删除发件记录或其他用户的邮件。清理开始后收到的新邮件会保留。此操作不可恢复，请输入“清空我的收件箱”确认。',
      '清空我的收件箱', {
        inputPlaceholder: '清空我的收件箱',
        inputValidator: value => value === '清空我的收件箱' || '请输入完整确认文字',
        confirmButtonText: '永久清空', cancelButtonText: '取消', type: 'warning', closeOnClickModal: false
      }
    );
  } catch { return; }
  clearingInbox.value = true;
  try {
    let progress = { jobId: sessionStorage.getItem(jobKey) };
    do {
      progress = await inboxClear(accountId, allReceive, confirmation.value, progress.jobId);
      sessionStorage.setItem(jobKey, progress.jobId);
      if (!progress.done) await sleep(1100);
    } while (!progress.done);
    sessionStorage.removeItem(jobKey);
    window.location.reload();
  } catch (error) {
    if (error.code === 400 && error.message === '清理任务已过期，请重新发起清理') sessionStorage.removeItem(jobKey);
  } finally { clearingInbox.value = false; }
}

const scroll = ref({})
const params = reactive({ timeSort: 0, keyword: '' });
const searchValue = ref('');
const searchInput = ref(null);
function applyQuickSearch(value) {
  const keyword = String(value || '').trim();
  if (params.keyword === keyword) return;
  params.keyword = keyword;
  scroll.value.refreshList();
}
function refreshSearch() {
  searchInput.value?.cancel();
  params.keyword = searchValue.value.trim();
}

onMounted(() => {
  emailStore.emailScroll = scroll;
  latest()
})


watch(() => accountStore.currentAccountId, () => {
  refreshSearch();
  scroll.value.refreshList();
})

function changeTimeSort() {
  params.timeSort = params.timeSort ? 0 : 1
  refreshSearch();
  scroll.value.refreshList();
}

function jumpContent(email) {
  emailStore.contentData.email = email
  emailStore.contentData.delType = 'logic'
  emailStore.contentData.showUnread = true
  emailStore.contentData.readScope = 'own'
  emailStore.contentData.showStar = true
  emailStore.contentData.showReply = true
  router.push('/message')
}

const existIds = new Set();

let pollingStopped = false;
onUnmounted(() => { pollingStopped = true; });

async function latest() {
  while (!pollingStopped) {

    let autoRefresh = settingStore.settings.autoRefresh;
    await sleep(autoRefresh > 1 ? Math.max(autoRefresh, 60) * 1000 : 3000);

    if (route.name !== 'email') {
      continue;
    }

    if (pollingStopped) return;

    if (clearingInbox.value || searchValue.value.trim() || params.keyword || document.hidden || scroll.value?.loading || scroll.value?.pageNumber !== 1) continue;

    const latestId = scroll.value.latestEmail?.emailId

    if (!scroll.value.firstLoad && autoRefresh > 1) {
      try {
        const accountId = accountStore.currentAccountId
        const allReceive = scroll.value.latestEmail?.allReceive
        const curTimeSort = params.timeSort
        const curKeyword = params.keyword
        let list = []

        //确保发起请求时最后一个邮件是当前账号的,或者
        if (accountId === scroll.value.latestEmail?.reqAccountId) {
          list = await emailLatest(latestId, accountId, allReceive);
        }

        //确保请求回来后，账号没有切换，时间排序没有改变，全部邮件类型没变
        if (!searchValue.value.trim() && params.keyword === curKeyword && accountId === accountStore.currentAccountId && params.timeSort === curTimeSort && allReceive === accountStore.currentAccount.allReceive) {
          if (list.length > 0) {

            for (let email of list) {

              email.reqAccountId = accountId;
              email.allReceive = allReceive;

              if (!existIds.has(email.emailId)) {

                existIds.add(email.emailId)
                scroll.value.addItem(email)

                await sleep(50)
              }

            }

          }

        }
      } catch (e) {
        if (e.code === 401 || e.code === 403 || /D1_ERROR|daily.*limit|每日.*限制|每日.*额度/i.test(e.message || '')) {
          settingStore.settings.autoRefresh = 0;
        }
        console.error(e)
      }
    }
  }
}

function addStar(email) {
  emailStore.starScroll?.addItem(email)
}

function cancelStar(email) {
  emailStore.starScroll?.deleteEmail([email.emailId])
}

function getEmailList(emailId, size) {
  const accountId =  accountStore.currentAccountId;
  const allReceive = accountStore.currentAccount.allReceive;
  return emailList(accountId, allReceive, emailId, params.timeSort, size, 0, true, params.keyword).then(data => {
    data.latestEmail.reqAccountId = accountId;
    data.latestEmail.allReceive = allReceive;
    return data;
  })
}

</script>
<style>
.icon {
  cursor: pointer;
}
</style>
