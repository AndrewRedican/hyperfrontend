import type { FlowStep } from '../models/step'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createStep, createSkippedResult } from '../models/step'
import { interpolate } from '../utils/interpolate'

/** Id of the step that creates the annotated release tag; other steps name it in `dependsOn` */
export const CREATE_TAG_STEP_ID = 'create-tag'

/**
 * Creates the create-tag step.
 *
 * This step:
 * 1. Creates an annotated git tag
 * 2. Uses the configured tag format
 *
 * State updates:
 * - tagName: Name of the created tag
 *
 * @returns A FlowStep that creates a git tag
 *
 * @example Creating an annotated version tag
 * ```typescript
 * import { createTagStep } from '@hyperfrontend/versioning'
 *
 * const step = createTagStep()
 * const result = await step.execute(context)
 *
 * // Get the created tag name
 * console.log(result.stateUpdates?.tagName)
 * // => 'my-lib@1.2.0'
 * ```
 */
export function createTagStep(): FlowStep {
  return createStep(
    CREATE_TAG_STEP_ID,
    'Create Git Tag',
    async (ctx) => {
      const { git, config, state, projectName, packageName, logger } = ctx
      const { nextVersion, bumpType, changelogEntry } = state

      if (config.skipGit) {
        return createSkippedResult('Git operations disabled')
      }

      if (config.skipTag) {
        return createSkippedResult('Tag creation disabled')
      }

      if (!nextVersion || bumpType === 'none') {
        return createSkippedResult('No version bump, no tag needed')
      }

      const tagName = interpolate(config.tagFormat ?? '${projectName}@${version}', {
        projectName,
        packageName,
        version: nextVersion,
      })

      if (config.dryRun) {
        return {
          status: 'success',
          stateUpdates: { tagName },
          message: `[DRY RUN] Would create tag: ${tagName}`,
        }
      }

      let tagMessage = `Release ${nextVersion}`
      if (changelogEntry && changelogEntry.sections.length > 0) {
        const highlights: string[] = []
        for (const section of changelogEntry.sections.slice(0, 3)) {
          const itemCount = section.items.length
          highlights.push(`${section.type}: ${itemCount} change${itemCount !== 1 ? 's' : ''}`)
        }
        tagMessage = `Release ${nextVersion}\n\n${highlights.join('\n')}`
      }

      try {
        const tag = git.createTag(tagName, {
          message: tagMessage,
        })
        logger.info(`Created tag: ${tag.name}`)

        return {
          status: 'success',
          stateUpdates: {
            tagName: tag.name,
          },
          message: `Created tag: ${tagName}`,
        }
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error : createError(String(error)),
          message: `Failed to create tag: ${tagName}`,
        }
      }
    },
    {
      dependsOn: ['create-commit'],
    }
  )
}

/**
 * Creates a step that pushes the created tag to remote.
 *
 * @returns A FlowStep that pushes the git tag
 *
 * @example Pushing the tag to remote
 * ```typescript
 * import { createPushTagStep } from '@hyperfrontend/versioning'
 *
 * const step = createPushTagStep()
 * const result = await step.execute(context)
 *
 * // Tag is pushed to remote
 * console.log(result.message)
 * // => 'Pushed tag: my-lib@1.2.0'
 * ```
 */
export function createPushTagStep(): FlowStep {
  return createStep(
    'push-tag',
    'Push Git Tag',
    async (ctx) => {
      const { git, config, state, logger } = ctx
      const { tagName } = state

      if (config.skipGit || config.skipTag) {
        return createSkippedResult('Git/tag operations disabled')
      }

      if (!tagName) {
        return createSkippedResult('No tag to push')
      }

      if (config.dryRun) {
        return {
          status: 'success',
          message: `[DRY RUN] Would push tag: ${tagName}`,
        }
      }

      try {
        git.pushTag(tagName)
        logger.info(`Pushed tag: ${tagName}`)

        return {
          status: 'success',
          message: `Pushed tag: ${tagName}`,
        }
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof Error ? error : createError(String(error)),
          message: `Failed to push tag: ${tagName}`,
        }
      }
    },
    {
      dependsOn: ['create-tag'],
      continueOnError: true,
    }
  )
}
