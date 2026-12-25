<template>
  <el-input class="mail-quick-search" :model-value="modelValue" :placeholder="$t('mailQuickSearchPlaceholder')"
            :aria-label="$t('mailQuickSearchPlaceholder')" maxlength="100" autocomplete="off" enterkeyhint="search" clearable
            @update:model-value="value => emit('update:modelValue', value)" @input="schedule" @clear="clear"
            @keydown.enter="onEnter">
    <template #prefix><Icon icon="iconoir:search" width="18" height="18" /></template>
  </el-input>
</template>

<script setup>
import {Icon} from '@iconify/vue';
import {onActivated, onBeforeUnmount, onDeactivated} from 'vue';
import {debounce} from 'lodash-es';
const props = defineProps({ modelValue: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue', 'search']);
const delayed = debounce(value => emit('search', value.trim()), 500);
function schedule(value) {
  delayed.cancel();
  if (!value.trim()) emit('search', '');
  else delayed(value);
}
function clear() { delayed.cancel(); emit('search', ''); }
function onEnter(event) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  delayed.cancel(); emit('search', props.modelValue.trim());
}
defineExpose({ cancel: () => delayed.cancel() });
onActivated(() => { if (props.modelValue.trim()) schedule(props.modelValue); });
onBeforeUnmount(() => delayed.cancel());
onDeactivated(() => delayed.cancel());
</script>

<style scoped>
.mail-quick-search { width: 280px; max-width: 100%; }
.mail-quick-search :deep(.el-input__wrapper) {
  min-height: 34px;
  border-radius: 7px;
  background: var(--el-bg-color);
  box-shadow: 0 0 0 1px var(--el-border-color) inset;
}
.mail-quick-search :deep(.el-input__wrapper.is-focus) { box-shadow: 0 0 0 1px var(--el-color-primary) inset; }
.mail-quick-search :deep(.el-input__prefix) { color: var(--el-text-color-secondary); }
</style>
