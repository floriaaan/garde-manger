/*
 * DIRECTION CONTRACT — the recipe editor (2026-12-22, #77)
 *
 * The first place a member writes a recipe by hand, and the place a dictated
 * or pasted recipe lands. One form for both, so a dictated recipe is saved
 * exactly like a typed one (`POST /api/recipes`, `source: 'user'`).
 *
 * Dictation is a helper sitting on top of the form, never a gate: the form is
 * usable without it, and an analysis only *fills* the form — nothing is saved
 * until "Enregistrer". A quantity the speaker didn't state clearly arrives
 * blank and flagged ("Quantité à préciser") rather than invented; the flag
 * never blocks saving, the member decides.
 *
 * The recorder looks and behaves like a voice message (hold, talk, release,
 * slide to cancel) in garde-manger's own material — see `voice-recorder.tsx`.
 * When the server can't transcribe audio (Ollama without a transcription
 * service), the mic is not drawn at all and pasting remains.
 */
import { useEffect, useState } from 'react'
import { AccessibilityInfo, KeyboardAvoidingView, Platform, TextInput } from 'react-native'
import { router, usePreventRemove } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from '../../i18n/index.js'
import { Text, XStack, YStack } from '../shared/tamagui-typed.js'
import { AppShell } from '../shared/app-shell.js'
import { ScreenHeader } from '../shared/screen-header.js'
import { CloseButton } from '../shared/close-button.js'
import { FormCard } from '../shared/form-card.js'
import { ActionSheet } from '../shared/action-sheet.js'
import { PillButton } from '../shared/pill-button.js'
import { Pressable } from '../shared/pressable.js'
import { AuthButton } from '../identity/auth-button.js'
import { FormField } from '../fridge/form-field.js'
import { useSoftPalette } from '../dashboard/soft-palette.js'
import type { SoftPalette } from '../dashboard/soft-palette.js'
import {
  BanIcon,
  ChefHatIcon,
  ClipboardIcon,
  ClockIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
  TriangleAlertIcon,
  UsersIcon,
} from '../dashboard/dashboard-icons.js'
import { useAiSettingsQuery } from '../../application/settings/ai-settings.query.js'
import { useParseRecipeMutation, useSaveRecipeMutation } from '../../application/recipe/recipe-dictation.mutations.js'
import type { ParsedRecipeDraft } from '../../domain/recipe/parsed-recipe-draft.js'
import { VoiceRecorder } from './voice-recorder.js'
import {
  canSave,
  EMPTY_FORM,
  emptyIngredient,
  fromParsedDraft,
  isFormEmpty,
  toSaveRecipeInput,
  type IngredientRow,
  type RecipeFormState,
} from './recipe-draft-form.js'

type ParseRequest = { kind: 'text'; text: string } | { kind: 'audio'; uri: string }

export function RecipeEditorScreen() {
  const { t } = useTranslation()
  const palette = useSoftPalette()
  const queryClient = useQueryClient()
  const aiSettings = useAiSettingsQuery()
  const audioDictation = aiSettings.data?.capabilities?.audioDictation === true

  const [form, setForm] = useState<RecipeFormState>(EMPTY_FORM)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [parseError, setParseError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [filledFromDictation, setFilledFromDictation] = useState(false)
  const [pendingDraft, setPendingDraft] = useState<ParsedRecipeDraft | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [exit, setExit] = useState<{ recipeId?: string } | null>(null)

  const parse = useParseRecipeMutation()
  const save = useSaveRecipeMutation()
  const empty = isFormEmpty(form)

  // Every way out (close, swipe-down, Android back) of a non-empty form asks first.
  usePreventRemove(!empty && exit === null, () => setConfirmDiscard(true))

  useEffect(() => {
    if (!exit) return
    if (router.canDismiss()) router.dismiss()
    else router.replace('/(tabs)/recipes')
    if (exit.recipeId) router.push({ pathname: '/(tabs)/recipes/[id]', params: { id: exit.recipeId } })
  }, [exit])

  function applyDraft(draft: ParsedRecipeDraft) {
    setForm(fromParsedDraft(draft))
    setFilledFromDictation(true)
    setPasteOpen(false)
    setPasteText('')
    AccessibilityInfo.announceForAccessibility(t('recipe.dictation.filled'))
  }

  async function analyze(request: ParseRequest) {
    if (parse.isPending) return
    setParseError(null)
    // Traced by the connector (`recipe.parse_draft` + parse mode); never the content.
    const result = await parse.mutateAsync(request)
    if (!result.ok) {
      setParseError(result.error.message)
      return
    }
    // Never overwrite what the member already typed without asking.
    if (isFormEmpty(form)) applyDraft(result.value)
    else setPendingDraft(result.value)
  }

  async function handleSave() {
    if (!canSave(form) || save.isPending) return
    setSaveError(null)
    const result = await save.mutateAsync(toSaveRecipeInput(form))
    if (!result.ok) {
      setSaveError(result.error.message)
      return
    }
    queryClient.invalidateQueries({ queryKey: ['recipes'] })
    setExit({ recipeId: result.value.id })
  }

  const update = (patch: Partial<RecipeFormState>) => setForm((previous) => ({ ...previous, ...patch }))
  const updateIngredient = (key: string, patch: Partial<IngredientRow>) =>
    setForm((previous) => ({
      ...previous,
      ingredients: previous.ingredients.map((row) => {
        if (row.key !== key) return row
        const next = { ...row, ...patch }
        // A quantity typed by the member settles the doubt.
        if (patch.quantity !== undefined && patch.quantity.trim()) next.uncertain = false
        return next
      }),
    }))

  return (
    <AppShell
      nav={{ kind: 'stack' }}
      header={
        <ScreenHeader
          palette={palette}
          icon={(color) => <ChefHatIcon size={19} color={color} />}
          title={t('recipe.editor.new_recipe')}
          trailing={
            <CloseButton
              testID="recipe-editor-close"
              palette={palette}
              onPress={() => (empty ? setExit({}) : setConfirmDiscard(true))}
            />
          }
        />
      }
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <YStack marginTop="$2" gap="$4">
          {/* The helper: dictate or paste. */}
          <FormCard palette={palette} gap="$3">
            <XStack alignItems="center" gap="$2">
              <SparklesIcon size={15} color={palette.ink} />
              <Text fontSize={15} fontWeight="800" color={palette.ink}>
                {t('recipe.dictation.title')}
              </Text>
            </XStack>
            <Text fontSize={12} fontWeight="500" color={palette.inkSecondary}>
              {t('recipe.dictation.subtitle')}
            </Text>

            {parse.isPending ? (
              <Text testID="recipe-editor-analyzing" fontSize={14} fontWeight="700" color={palette.ink} accessibilityLiveRegion="polite">
                {t('recipe.dictation.analyzing')}
              </Text>
            ) : (
              <>
                {audioDictation ? (
                  <VoiceRecorder palette={palette} onRecorded={(uri) => void analyze({ kind: 'audio', uri })} />
                ) : null}
                {pasteOpen || !audioDictation ? (
                  <YStack gap="$2">
                    <MultilineField
                      testID="recipe-editor-paste"
                      label={t('recipe.dictation.paste_label')}
                      placeholder={t('recipe.dictation.paste_placeholder')}
                      value={pasteText}
                      onChangeText={setPasteText}
                      palette={palette}
                      minHeight={110}
                    />
                    <PillButton
                      testID="recipe-editor-analyze"
                      label={t('recipe.dictation.analyze')}
                      palette={palette}
                      disabled={!pasteText.trim()}
                      onPress={() => void analyze({ kind: 'text', text: pasteText })}
                      icon={(color) => <SparklesIcon size={15} color={color} />}
                    />
                  </YStack>
                ) : (
                  <PillButton
                    testID="recipe-editor-paste-open"
                    label={t('recipe.dictation.paste_instead')}
                    palette={palette}
                    tone="quiet"
                    size="dense"
                    onPress={() => setPasteOpen(true)}
                    icon={(color) => <ClipboardIcon size={15} color={color} />}
                  />
                )}
              </>
            )}
            {parseError ? (
              <Text testID="recipe-editor-parse-error" fontSize={13} color={palette.expiredText} accessibilityLiveRegion="polite">
                {parseError}
              </Text>
            ) : null}
            {filledFromDictation ? (
              <Text fontSize={12} fontWeight="600" color={palette.inkSecondary}>
                {t('recipe.dictation.filled')}
              </Text>
            ) : null}
          </FormCard>

          {/* The recipe itself — same model as any manual recipe. */}
          <FormCard palette={palette} gap="$3">
            <FormField
              testID="recipe-editor-title"
              label={t('recipe.editor.title')}
              value={form.title}
              onChangeText={(title) => update({ title })}
              palette={palette}
              surface="card"
              icon={(color) => <PencilIcon size={13} color={color} />}
            />
            <XStack gap="$2">
              <YStack flex={1}>
                <FormField
                  testID="recipe-editor-servings"
                  label={t('recipe.editor.servings')}
                  value={form.servings}
                  onChangeText={(servings) => update({ servings })}
                  palette={palette}
                  surface="card"
                  keyboardType="number-pad"
                  icon={(color) => <UsersIcon size={13} color={color} />}
                />
              </YStack>
              <YStack flex={1}>
                <FormField
                  testID="recipe-editor-time"
                  label={t('recipe.editor.preparation_time')}
                  value={form.preparationTime}
                  onChangeText={(preparationTime) => update({ preparationTime })}
                  palette={palette}
                  surface="card"
                  keyboardType="number-pad"
                  icon={(color) => <ClockIcon size={13} color={color} />}
                />
              </YStack>
            </XStack>

            <SectionLabel palette={palette} label={t('recipe.editor.ingredients')} />
            {form.ingredients.map((row, index) => (
              <IngredientEditorRow
                key={row.key}
                index={index}
                row={row}
                palette={palette}
                onChange={(patch) => updateIngredient(row.key, patch)}
                onRemove={
                  form.ingredients.length > 1
                    ? () => update({ ingredients: form.ingredients.filter((r) => r.key !== row.key) })
                    : undefined
                }
              />
            ))}
            <PillButton
              testID="recipe-editor-add-ingredient"
              label={t('recipe.editor.add_ingredient')}
              palette={palette}
              tone="quiet"
              size="dense"
              onPress={() => update({ ingredients: [...form.ingredients, emptyIngredient()] })}
              icon={(color) => <PlusIcon size={15} color={color} />}
            />

            <SectionLabel palette={palette} label={t('recipe.editor.steps')} />
            {form.steps.map((step, index) => (
              <XStack key={index} gap="$2" alignItems="flex-start">
                <Text fontSize={14} fontWeight="800" color={palette.inkSecondary} paddingTop={12} width={20}>
                  {index + 1}.
                </Text>
                <YStack flex={1}>
                  <MultilineField
                    testID={`recipe-editor-step-${index}`}
                    label={t('recipe.editor.step_placeholder', { value1: index + 1 })}
                    hideLabel
                    placeholder={t('recipe.editor.step_placeholder', { value1: index + 1 })}
                    value={step}
                    onChangeText={(text) => update({ steps: form.steps.map((s, i) => (i === index ? text : s)) })}
                    palette={palette}
                    minHeight={44}
                  />
                </YStack>
                {form.steps.length > 1 ? (
                  <RemoveButton
                    testID={`recipe-editor-remove-step-${index}`}
                    label={t('recipe.editor.remove_step')}
                    palette={palette}
                    onPress={() => update({ steps: form.steps.filter((_, i) => i !== index) })}
                  />
                ) : null}
              </XStack>
            ))}
            <PillButton
              testID="recipe-editor-add-step"
              label={t('recipe.editor.add_step')}
              palette={palette}
              tone="quiet"
              size="dense"
              onPress={() => update({ steps: [...form.steps, ''] })}
              icon={(color) => <PlusIcon size={15} color={color} />}
            />

            <MultilineField
              testID="recipe-editor-description"
              label={t('recipe.editor.description')}
              value={form.description}
              onChangeText={(description) => update({ description })}
              palette={palette}
              minHeight={60}
            />
            <FormField
              testID="recipe-editor-tags"
              label={t('recipe.editor.tags')}
              value={form.tags}
              onChangeText={(tags) => update({ tags })}
              palette={palette}
              surface="card"
              autoCapitalize="none"
              icon={(color) => <TagIcon size={13} color={color} />}
            />

            {!form.title.trim() && !empty ? (
              <Text fontSize={12} fontWeight="600" color={palette.inkSecondary}>
                {t('recipe.editor.title_required')}
              </Text>
            ) : null}
            {saveError ? (
              <Text testID="recipe-editor-save-error" fontSize={13} color={palette.expiredText}>
                {saveError}
              </Text>
            ) : null}
            <AuthButton
              testID="recipe-editor-save"
              label={t('recipe.editor.save')}
              pendingLabel={t('recipe.editor.saving')}
              pending={save.isPending}
              disabled={!canSave(form) || parse.isPending}
              onPress={handleSave}
            />
          </FormCard>
        </YStack>
      </KeyboardAvoidingView>

      <ActionSheet
        visible={pendingDraft !== null}
        title={t('recipe.dictation.replace_title')}
        description={t('recipe.dictation.replace_message')}
        options={[
          {
            testID: 'recipe-editor-replace-confirm',
            label: t('recipe.dictation.replace_confirm'),
            icon: (color) => <SparklesIcon size={18} color={color} />,
            tint: palette.mintPale,
            onPress: () => {
              if (pendingDraft) applyDraft(pendingDraft)
              setPendingDraft(null)
            },
          },
        ]}
        onClose={() => setPendingDraft(null)}
      />
      <ActionSheet
        visible={confirmDiscard}
        title={t('recipe.editor.discard_title')}
        description={t('recipe.editor.discard_message')}
        options={[
          {
            testID: 'recipe-editor-discard-confirm',
            label: t('recipe.editor.discard_confirm'),
            icon: (color) => <BanIcon size={18} color={color} />,
            tint: palette.expiredBg,
            destructive: true,
            onPress: () => {
              setConfirmDiscard(false)
              setExit({})
            },
          },
        ]}
        onClose={() => setConfirmDiscard(false)}
      />
    </AppShell>
  )
}

function SectionLabel({ palette, label }: { palette: SoftPalette; label: string }) {
  return (
    <Text fontSize={13} fontWeight="800" color={palette.ink} marginTop="$2">
      {label}
    </Text>
  )
}

function IngredientEditorRow({
  index,
  row,
  palette,
  onChange,
  onRemove,
}: {
  index: number
  row: IngredientRow
  palette: SoftPalette
  onChange: (patch: Partial<IngredientRow>) => void
  onRemove?: () => void
}) {
  const { t } = useTranslation()
  return (
    <YStack
      gap="$1.5"
      padding={row.uncertain ? '$2' : 0}
      borderRadius={14}
      backgroundColor={row.uncertain ? palette.soonBg : 'transparent'}
    >
      <XStack gap="$2" alignItems="center">
        <YStack flex={3}>
          <CompactInput
            testID={`recipe-editor-ingredient-${index}-label`}
            label={t('recipe.editor.ingredient_label')}
            value={row.label}
            onChangeText={(label) => onChange({ label })}
            palette={palette}
          />
        </YStack>
        <YStack flex={1.2}>
          <CompactInput
            testID={`recipe-editor-ingredient-${index}-quantity`}
            label={t('recipe.editor.quantity')}
            value={row.quantity}
            onChangeText={(quantity) => onChange({ quantity })}
            palette={palette}
            keyboardType="decimal-pad"
            highlighted={row.uncertain}
          />
        </YStack>
        <YStack flex={1.2}>
          <CompactInput
            testID={`recipe-editor-ingredient-${index}-unit`}
            label={t('recipe.editor.unit')}
            value={row.unit}
            onChangeText={(unit) => onChange({ unit })}
            palette={palette}
          />
        </YStack>
        {onRemove ? (
          <RemoveButton
            testID={`recipe-editor-remove-ingredient-${index}`}
            label={t('recipe.editor.remove_ingredient')}
            palette={palette}
            onPress={onRemove}
          />
        ) : null}
      </XStack>
      {row.uncertain ? (
        <XStack gap="$1.5" alignItems="center" testID={`recipe-editor-ingredient-${index}-uncertain`}>
          <TriangleAlertIcon size={12} color={palette.soonText} />
          <Text fontSize={11} fontWeight="700" color={palette.soonText}>
            {t('recipe.editor.quantity_to_check')}
          </Text>
        </XStack>
      ) : null}
    </YStack>
  )
}

function CompactInput({
  testID,
  label,
  value,
  onChangeText,
  palette,
  keyboardType,
  highlighted = false,
}: {
  testID: string
  label: string
  value: string
  onChangeText: (text: string) => void
  palette: SoftPalette
  keyboardType?: 'decimal-pad'
  highlighted?: boolean
}) {
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.inkSecondary}
      value={value}
      onChangeText={onChangeText}
      keyboardType={keyboardType}
      style={{
        minHeight: 44,
        borderRadius: 12,
        paddingHorizontal: 10,
        fontSize: 15,
        color: palette.ink,
        backgroundColor: palette.creamPill,
        borderWidth: 2,
        borderColor: highlighted ? palette.soonText : palette.creamPillEdge,
      }}
    />
  )
}

function MultilineField({
  testID,
  label,
  hideLabel = false,
  placeholder,
  value,
  onChangeText,
  palette,
  minHeight,
}: {
  testID: string
  label: string
  hideLabel?: boolean
  placeholder?: string
  value: string
  onChangeText: (text: string) => void
  palette: SoftPalette
  minHeight: number
}) {
  return (
    <YStack gap="$2">
      {hideLabel ? null : (
        <Text fontSize={12} fontWeight="700" color={palette.ink}>
          {label}
        </Text>
      )}
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={palette.inkSecondary}
        value={value}
        onChangeText={onChangeText}
        multiline
        textAlignVertical="top"
        style={{
          minHeight,
          borderRadius: 12,
          paddingHorizontal: 12,
          paddingVertical: 10,
          fontSize: 15,
          color: palette.ink,
          backgroundColor: palette.creamPill,
          borderWidth: 2,
          borderColor: palette.creamPillEdge,
        }}
      />
    </YStack>
  )
}

function RemoveButton({
  testID,
  label,
  palette,
  onPress,
}: {
  testID: string
  label: string
  palette: SoftPalette
  onPress: () => void
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      <TrashIcon size={16} color={palette.inkSecondary} />
    </Pressable>
  )
}
