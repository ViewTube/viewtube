<script setup lang="ts">
import type { ApiDto } from '@viewtube/shared';
import About from '~/components/About.vue';
import BadgeButton from '~/components/buttons/BadgeButton.vue';
import MultiOptionButton from '~/components/buttons/MultiOptionButton.vue';
import SubscribeButton from '~/components/buttons/SubscribeButton.vue';
import SwitchButton from '~/components/buttons/SwitchButton.vue';
import Comment from '~/components/Comment.vue';
import ErrorPage from '~/components/error/Page.vue';
import Dropdown from '~/components/filter/Dropdown.vue';
import PlayerErrorOverlay from '~/components/flip/PlayerErrorOverlay.vue';
import CheckBox from '~/components/form/CheckBox.vue';
import FileButton from '~/components/form/FileButton.vue';
import FormInput from '~/components/form/FormInput.vue';
import IconSwitcher from '~/components/form/IconSwitcher.vue';
import SubmitButton from '~/components/form/SubmitButton.vue';
import CategoryHeader from '~/components/header/CategoryHeader.vue';
import InformationHint from '~/components/hints/InformationHint.vue';
import ChannelEntry from '~/components/list/ChannelEntry.vue';
import PlaylistEntry from '~/components/list/PlaylistEntry.vue';
import SeparatorSmall from '~/components/list/SeparatorSmall.vue';
import VideoEntry from '~/components/list/VideoEntry.vue';
import Pagination from '~/components/pagination/Pagination.vue';
import Confirmation from '~/components/popup/Confirmation.vue';
import RangeInput from '~/components/RangeInput.vue';
import SectionSubtitle from '~/components/SectionSubtitle.vue';
import SectionTitle from '~/components/SectionTitle.vue';
import Settings from '~/components/Settings.vue';
import SmallSearchBox from '~/components/SmallSearchBox.vue';
import Spinner from '~/components/Spinner.vue';
import TabMenu from '~/components/tab/Menu.vue';
import ShareMenu from '~/components/watch/ShareMenu.vue';
import { useMessagesStore } from '~/store/messages';
import { iconSafelist } from '~/utils/icons';
import { defaultThemes, useCurrentTheme } from '~/utils/themes';

useHead({ title: 'Components' });

type Theme = (typeof defaultThemes)[number];

// 'app' follows the theme chosen in Settings; the others only restyle this page.
const themeChoice = ref('app');
const shownThemes = computed((): Array<Theme | null> => {
  if (themeChoice.value === 'app') return [null];
  if (themeChoice.value === 'all') return defaultThemes;
  return defaultThemes.filter(theme => theme.value === themeChoice.value);
});

const { currentTheme } = useCurrentTheme();
const tokenNames = Object.keys(defaultThemes[0]).filter(key => key !== 'value' && key !== 'name');
const columnKey = (theme: Theme | null) => theme?.value ?? 'app';
const tokenValues = (theme: Theme | null) => theme ?? currentTheme.value;
const themeStyle = (theme: Theme | null) =>
  theme ? Object.fromEntries(tokenNames.map(name => [`--${name}`, theme[name]])) : {};

const messagesStore = useMessagesStore();
const showMessage = (kind: 'info' | 'error' | 'action') => {
  if (kind === 'info') {
    messagesStore.createMessage({
      type: 'info',
      title: 'Saved',
      message: 'Your settings were saved.'
    });
  } else if (kind === 'error') {
    messagesStore.createMessage({
      type: 'error',
      title: 'Could not load the video',
      message: 'YouTube did not answer in time. Try again in a moment.'
    });
  } else {
    messagesStore.createMessage({
      type: 'info',
      title: 'New version available',
      message: 'Click to reload the page.',
      dismissDelay: 0,
      clickAction: () => {}
    });
  }
};

const openDialog = ref<{ column: string; name: 'confirmation' | 'settings' | 'about' } | null>(
  null
);
const isDialogOpen = (theme: Theme | null, name: string) =>
  openDialog.value?.column === columnKey(theme) && openDialog.value?.name === name;
const closeDialog = () => (openDialog.value = null);

const textValue = ref('');
const passwordValue = ref('');
const filledValue = ref('A value that is already filled in');
const searchValue = ref('');
const checkboxOn = ref(true);
const checkboxOff = ref(false);
const switchOn = ref(true);
const switchOff = ref(false);
const multiOption = ref('skip');
const multiOptions = [
  { label: 'Skip', value: 'skip' },
  { label: 'Ask', value: 'ask' },
  { label: 'Show', value: 'show' },
  { label: 'None', value: 'none' }
];
const dropdownValue = ref('relevance');
const dropdownValues = [
  { name: 'Relevance', value: 'relevance' },
  { name: 'Upload date', value: 'upload_date' },
  { name: 'View count', value: 'view_count' },
  { name: 'Rating', value: 'rating' }
];
const rangeValue = ref(0.6);
const deviceIcon = ref('mdi:monitor');
const deviceIcons = ['mdi:monitor', 'mdi:cellphone', 'mdi:television', 'mdi:at'];

const pageCount = ref(12);
const currentPage = ref(4);

const tabPages = [
  { title: 'Home', link: '/dev/components', pageName: 'home' },
  { title: 'Videos', link: '/dev/components', pageName: 'videos' },
  { title: 'Shorts', link: '/dev/components', pageName: 'shorts' },
  { title: 'Playlists', link: '/dev/components', pageName: 'playlists' },
  { title: 'Community', link: '/dev/components', pageName: 'community' }
];
const currentTab = ref('videos');

const icons = iconSafelist.map(icon => icon.replace(/^i-mdi-/, 'mdi:'));

// The image proxy only accepts YouTube hosts, so every picture comes from one video that has
// all thumbnail sizes.
const videoId = 'dQw4w9WgXcQ';
const channelId = 'UCuAXFkgsw1L7xaCfnd5JJOw';
const avatar = { url: `https://i.ytimg.com/vi/${videoId}/default.jpg`, width: 120, height: 90 };
const thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

const videos = [
  {
    videoId,
    title: 'Never Gonna Give You Up',
    author: 'Rick Astley',
    authorId: channelId,
    authorThumbnails: [avatar],
    lengthSeconds: 213,
    viewCount: 1700000000,
    publishedText: '17 years ago'
  },
  {
    videoId,
    title:
      'A title long enough to need both lines of the card, and then a few more words that get cut off',
    author: 'A channel name that is far too long to fit beside the picture',
    authorId: channelId,
    authorThumbnails: [avatar],
    authorVerified: true,
    lengthSeconds: 3725,
    viewCount: 1,
    publishedText: '3 days ago',
    description: 'A description, shown when the information button on the card is used.',
    userData: { videoLength: 3725, watchProgress: 2400 }
  },
  {
    videoId,
    title: 'A live stream',
    author: 'Rick Astley',
    authorId: channelId,
    authorThumbnails: [avatar],
    live: true,
    viewCountText: '1,204 watching'
  }
];

const playlists = [
  {
    title: 'A playlist',
    playlistId: 'PLdemo1',
    thumbnail,
    videoCount: 24,
    author: 'Rick Astley',
    authorId: channelId
  },
  {
    title: 'A playlist title that is much too long to fit on one line of the card',
    playlistId: 'PLdemo2',
    thumbnail,
    videoCountString: '1,042 videos',
    owner: {
      name: 'An Extraordinarily Long Channel Name Incorporated',
      channelID: channelId,
      verified: true
    }
  }
];

const channels = [
  { author: 'Rick Astley', authorId: channelId, videoCount: 1, subscribers: 4200000 },
  {
    author: 'Extraordinarily Long Channel Name',
    authorId: channelId,
    verified: true,
    videoCount: 1834,
    subscribers: 12500000
  },
  {
    author: 'Rick Astley',
    authorId: channelId,
    thumbnails: [avatar],
    videoCount: 300,
    subscribers: 4200000
  }
];

const comments: Array<ApiDto<'VTCommentDto'>> = [
  {
    id: 'demo-1',
    content: 'A short comment.',
    likeCount: 12,
    replyCount: 0,
    published: { date: '2026-12-01T10:00:00.000Z', text: '4 weeks ago' },
    author: { id: 'UCdemo1', name: '@someone', thumbnails: [avatar] }
  },
  {
    id: 'demo-2',
    content:
      'A pinned comment by the channel, with a heart and a timestamp at 0:12.\nIt runs over several lines, because comments often do, and the card has to hold all of it without breaking the layout around it.',
    pinned: true,
    creatorHeart: true,
    channelOwner: true,
    isEdited: true,
    likeCount: 48210,
    replyCount: 12,
    hasReplies: true,
    published: { date: '2026-11-01T10:00:00.000Z', text: '2 months ago' },
    author: { id: channelId, name: '@RickAstleyYT', isVerified: true, thumbnails: [avatar] }
  }
];

const playerError = {
  code: 'demo',
  message: 'This video could not be played. YouTube may have changed something on its side.',
  fatal: true
};
</script>

<template>
  <div class="dev-components">
    <div class="dev-toolbar">
      <label>
        Theme
        <select v-model="themeChoice">
          <option value="app">App theme</option>
          <option v-for="theme in defaultThemes" :key="theme.value" :value="theme.value">
            {{ theme.name }}
          </option>
          <option value="all">All four</option>
        </select>
      </label>
      <span class="dev-toolbar-group">
        Messages
        <button type="button" @click="showMessage('info')">Info</button>
        <button type="button" @click="showMessage('error')">Error</button>
        <button type="button" @click="showMessage('action')">Persistent</button>
      </span>
      <span class="dev-note">Messages, tooltips and the QR code always use the app theme.</span>
    </div>

    <div class="dev-columns" :class="{ multiple: shownThemes.length > 1 }">
      <div
        v-for="theme in shownThemes"
        :key="columnKey(theme)"
        class="dev-column"
        :style="themeStyle(theme)"
      >
        <h1 v-if="theme" class="dev-column-title">{{ theme.name }}</h1>

        <section class="dev-section">
          <h2 class="dev-section-title">Colour tokens</h2>
          <div class="dev-tokens">
            <div v-for="token in tokenNames" :key="token" class="dev-token">
              <span class="dev-swatch" :style="{ background: `var(--${token})` }" />
              <code>{{ token }}</code>
              <code class="dev-token-value">{{ tokenValues(theme)[token] }}</code>
            </div>
          </div>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Headings</h2>
          <SectionTitle title="Section title" />
          <SectionTitle title="Section title with link" link="/dev/components" />
          <SectionSubtitle title="Section subtitle" />
          <SeparatorSmall>Separator</SeparatorSmall>
          <div class="dev-menu-sample">
            <CategoryHeader>Category header</CategoryHeader>
          </div>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Buttons</h2>
          <div class="dev-row">
            <figure>
              <BadgeButton :click="() => {}">Label</BadgeButton>
              <figcaption>default</figcaption>
            </figure>
            <figure>
              <BadgeButton :click="() => {}"
                ><VTIcon name="mdi:share" />
                <p>Share</p></BadgeButton
              >
              <figcaption>icon</figcaption>
            </figure>
            <figure>
              <BadgeButton :click="() => {}" selected>Selected</BadgeButton>
              <figcaption>selected</figcaption>
            </figure>
            <figure>
              <BadgeButton :click="() => {}" disabled>Disabled</BadgeButton>
              <figcaption>disabled</figcaption>
            </figure>
            <figure>
              <BadgeButton :click="() => {}" loading>Loading</BadgeButton>
              <figcaption>loading</figcaption>
            </figure>
            <figure>
              <BadgeButton :click="() => {}"><VTIcon name="mdi:qrcode" /></BadgeButton>
              <figcaption>icon only</figcaption>
            </figure>
          </div>
          <div class="dev-row">
            <figure class="dev-wide">
              <form @submit.prevent>
                <SubmitButton label="Submit" />
              </form>
              <figcaption>SubmitButton</figcaption>
            </figure>
            <figure class="dev-wide">
              <FileButton label="Choose a file" accept="image/*"
                ><VTIcon name="mdi:import"
              /></FileButton>
              <figcaption>FileButton</figcaption>
            </figure>
          </div>
          <div class="dev-row">
            <figure>
              <SubscribeButton channel-id="UCdemo" />
              <figcaption>subscribe (disabled when signed out)</figcaption>
            </figure>
            <figure>
              <SubscribeButton channel-id="UCdemo" is-initially-subscribed />
              <figcaption>subscribed</figcaption>
            </figure>
            <figure class="dev-share-menu">
              <ShareMenu video-id="dQw4w9WgXcQ" />
              <figcaption>ShareMenu</figcaption>
            </figure>
          </div>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Form controls</h2>
          <form class="dev-form" @submit.prevent>
            <FormInput
              :id="`${columnKey(theme)}-username`"
              v-model="textValue"
              type="username"
              label="Username"
            />
            <FormInput
              :id="`${columnKey(theme)}-password`"
              v-model="passwordValue"
              type="password"
              label="Password"
            />
            <FormInput
              :id="`${columnKey(theme)}-filled`"
              v-model="filledValue"
              type="text"
              label="Filled"
            />
          </form>
          <div class="dev-row">
            <figure class="dev-stack">
              <CheckBox :value="checkboxOn" label="On" @valuechange="checkboxOn = $event" />
              <CheckBox :value="checkboxOff" label="Off" @valuechange="checkboxOff = $event" />
              <CheckBox :value="true" label="Disabled" disabled />
              <figcaption>CheckBox</figcaption>
            </figure>
            <figure class="dev-stack">
              <SwitchButton
                :value="switchOn"
                label="Autoplay"
                small-label="Plays the next video"
                small-label-negative="Stops after this video"
                @valuechange="switchOn = $event"
              />
              <SwitchButton :value="switchOff" label="Off" @valuechange="switchOff = $event" />
              <SwitchButton :value="true" label="Disabled" disabled />
              <figcaption>SwitchButton</figcaption>
            </figure>
          </div>
          <div class="dev-row">
            <figure class="dev-wide">
              <MultiOptionButton
                v-model="multiOption"
                :options="multiOptions"
                label="Sponsor"
                color-mark="#00d400"
              />
              <figcaption>MultiOptionButton</figcaption>
            </figure>
            <figure>
              <Dropdown
                :values="dropdownValues"
                :value="dropdownValue"
                label="Sort by"
                @valuechange="dropdownValue = $event.value"
              />
              <figcaption>Dropdown</figcaption>
            </figure>
          </div>
          <div class="dev-row">
            <figure>
              <SmallSearchBox v-model="searchValue" label="Search history" />
              <figcaption>SmallSearchBox</figcaption>
            </figure>
            <figure class="dev-on-video">
              <RangeInput v-model="rangeValue" />
              <figcaption>RangeInput (over video only)</figcaption>
            </figure>
            <figure>
              <IconSwitcher v-model="deviceIcon" :available-icons="deviceIcons" />
              <figcaption>IconSwitcher</figcaption>
            </figure>
          </div>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Feedback</h2>
          <div class="dev-row">
            <figure class="dev-wide">
              <InformationHint>Usernames are case sensitive</InformationHint>
              <figcaption>InformationHint</figcaption>
            </figure>
            <figure class="dev-spinner">
              <Spinner />
              <figcaption>Spinner</figcaption>
            </figure>
            <figure>
              <div class="dev-error-page">
                <ErrorPage text="This channel could not be loaded." />
              </div>
              <figcaption>error/Page</figcaption>
            </figure>
          </div>
          <figure class="dev-player">
            <div class="dev-player-frame">
              <PlayerErrorOverlay :error="playerError" />
            </div>
            <figcaption>PlayerErrorOverlay ("Try again" reloads this page)</figcaption>
          </figure>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Navigation</h2>
          <TabMenu
            :pages="tabPages"
            :current-page="currentTab"
            @change-page="currentTab = $event"
          />
          <div class="dev-row">
            <label class="dev-number">
              Pages <input v-model.number="pageCount" type="number" min="0" />
            </label>
            <label class="dev-number">
              Current <input v-model.number="currentPage" type="number" min="0" />
            </label>
          </div>
          <Pagination :page-count="pageCount" :current-page="currentPage" />
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Cards</h2>
          <div class="dev-grid">
            <VideoEntry v-for="(video, index) in videos" :key="index" :video="video" />
            <PlaylistEntry
              v-for="playlist in playlists"
              :key="playlist.playlistId"
              :playlist="playlist"
            />
          </div>
          <div class="dev-row">
            <ChannelEntry v-for="(channel, index) in channels" :key="index" :channel="channel" />
          </div>
          <ChannelEntry :channel="channels[1]" horizontal />
          <div class="dev-comments">
            <Comment v-for="comment in comments" :key="comment.id" :comment="comment" />
          </div>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Dialogs</h2>
          <div class="dev-row">
            <button
              type="button"
              @click="openDialog = { column: columnKey(theme), name: 'confirmation' }"
            >
              Confirmation
            </button>
            <button
              type="button"
              @click="openDialog = { column: columnKey(theme), name: 'settings' }"
            >
              Settings
            </button>
            <button type="button" @click="openDialog = { column: columnKey(theme), name: 'about' }">
              About
            </button>
          </div>
          <transition name="fade-down">
            <Confirmation
              v-if="isDialogOpen(theme, 'confirmation')"
              title="Sign out"
              message="Do you want to sign out?"
              @close="closeDialog"
            >
              <BadgeButton :click="closeDialog">Cancel</BadgeButton>
              <BadgeButton :click="closeDialog">OK</BadgeButton>
            </Confirmation>
          </transition>
          <transition name="fade-down">
            <Settings v-if="isDialogOpen(theme, 'settings')" @close="closeDialog" />
          </transition>
          <transition name="fade-down">
            <About v-if="isDialogOpen(theme, 'about')" @close="closeDialog" />
          </transition>
        </section>

        <section class="dev-section">
          <h2 class="dev-section-title">Icons ({{ icons.length }}, from the safelist)</h2>
          <div class="dev-icons">
            <div v-for="icon in icons" :key="icon" class="dev-icon">
              <VTIcon :name="icon" />
              <code>{{ icon.replace('mdi:', '') }}</code>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.dev-components {
  margin-top: variables.$header-height;
  font-family: variables.$default-font;
}

.dev-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 20px;
  padding: 10px 15px;
  background-color: var(--bgcolor-alt);
  border-bottom: 1px solid var(--bgcolor-alt-light);
  font-size: 0.9rem;

  .dev-toolbar-group {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .dev-note {
    color: var(--subtitle-color-light);
  }
}

.dev-columns {
  &.multiple {
    display: grid;
    grid-template-columns: repeat(4, minmax(420px, 1fr));
    overflow-x: auto;
  }
}

.dev-column {
  min-width: 0;
  padding: 0 15px 60px;
  background-color: var(--bgcolor-main);
  color: var(--title-color);
}

.dev-column-title {
  padding: 20px 0 0;
  font-size: 1.2rem;
}

.dev-section {
  padding: 20px 0;
  border-bottom: 1px dashed var(--bgcolor-alt-light);
}

.dev-section-title {
  margin: 0 0 15px;
  font-family: monospace;
  font-size: 0.9rem;
  font-weight: normal;
  color: var(--subtitle-color-light);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.dev-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 20px;
  margin: 10px 0;
}

figure {
  margin: 0;

  &.dev-wide {
    flex: 1 1 300px;
  }

  figcaption {
    margin-top: 6px;
    font-family: monospace;
    font-size: 0.75rem;
    color: var(--subtitle-color-light);
  }
}

.dev-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.dev-tokens {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 6px 20px;
}

.dev-token {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;

  .dev-swatch {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 4px;
    outline: 1px solid var(--bgcolor-alt-light);
  }

  .dev-token-value {
    margin-left: auto;
    color: var(--subtitle-color-light);
  }
}

.dev-menu-sample {
  max-width: 300px;
  background-color: var(--bgcolor-alt);
}

.dev-share-menu {
  width: 220px;
}

.dev-form {
  max-width: 500px;
}

.dev-on-video {
  width: 200px;
  padding: 15px;
  background-color: #000;
}

.dev-spinner {
  position: relative;
  width: 120px;
  height: 90px;
}

.dev-error-page {
  width: 300px;
  height: 120px;
}

.dev-player-frame {
  position: relative;
  overflow: hidden;
  max-width: 640px;
  aspect-ratio: 16 / 9;
  background-color: #000;
}

.dev-number input {
  width: 60px;
  margin-left: 5px;
}

.dev-grid {
  @include mixins.viewtube-grid;
  margin-bottom: 20px;
}

.dev-comments {
  max-width: 700px;
  margin-top: 20px;
}

.dev-icons {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}

.dev-icon {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.75rem;
}
</style>
