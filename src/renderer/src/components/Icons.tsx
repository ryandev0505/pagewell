import {
  Add20Regular,
  ArrowDownload20Regular,
  ArrowRedo20Regular,
  ArrowUndo20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowSort20Regular,
  ArrowSync20Regular,
  BookGlobe20Regular,
  BookLetter20Regular,
  Bookmark20Filled,
  Bookmark20Regular,
  TextQuote20Regular,
  TextUnderline20Regular,
  BookOpen20Regular,
  BookStar20Regular,
  Checkmark20Regular,
  CheckmarkCircle20Regular,
  CloudSync20Regular,
  ChevronDown20Regular,
  ChevronLeft20Regular,
  ChevronRight20Regular,
  Collections20Regular,
  Copy20Regular,
  DarkTheme20Regular,
  Delete20Regular,
  DesktopPulse20Regular,
  Dismiss20Regular,
  Certificate20Regular,
  Code20Regular,
  DocumentBulletList20Regular,
  DocumentCheckmark20Regular,
  FolderOpen20Regular,
  FullScreenMaximize20Regular,
  Globe20Regular,
  Grid20Regular,
  Headphones20Regular,
  Notebook20Regular,
  Home20Regular,
  Heart20Regular,
  Info20Filled,
  Info20Regular,
  Person20Regular,
  PersonFeedback20Regular,
  PersonVoice20Regular,
  Library20Regular,
  List20Regular,
  LocalLanguage20Regular,
  Mail20Regular,
  MoreHorizontal20Regular,
  Next20Regular,
  Note20Regular,
  NoteEdit20Regular,
  Options20Regular,
  Pause20Filled,
  Play20Filled,
  Previous20Regular,
  Search20Regular,
  Settings20Regular,
  Share20Regular,
  SkipBack1520Regular,
  SkipForward1520Regular,
  Speaker220Regular,
  Stop20Filled,
  Target20Regular,
  TextBulletListLtr20Regular,
  TextFont20Regular,
  TextWrap20Regular,
  TopSpeed20Regular,
  WeatherMoon20Regular
} from '@fluentui/react-icons'
// your data is safe and yours
import {
  Archive20Regular,
  ArchiveArrowBack20Regular,
  ArrowExportLtr20Regular,
  CheckmarkCircle20Filled,
  ErrorCircle20Filled,
  Warning20Filled
} from '@fluentui/react-icons'
import type { SVGProps } from 'react'

/**
 * Icons from Microsoft's Fluent UI System Icons (MIT licence), the icon set of
 * Windows 11. The exported names describe the role of each icon in Pagewell.
 */
type IconProps = SVGProps<SVGSVGElement> & { className?: string }

export const IconLibrary = (p: IconProps): React.JSX.Element => <Library20Regular {...p} />
export const IconHome = (p: IconProps): React.JSX.Element => <Home20Regular {...p} />
export const IconWantToRead = (p: IconProps): React.JSX.Element => <BookStar20Regular {...p} />
export const IconFinished = (p: IconProps): React.JSX.Element => <CheckmarkCircle20Regular {...p} />
export const IconCollection = (p: IconProps): React.JSX.Element => <Collections20Regular {...p} />
export const IconPlus = (p: IconProps): React.JSX.Element => <Add20Regular {...p} />
/** free books (public-domain library) */
export const IconStore = (p: IconProps): React.JSX.Element => <BookGlobe20Regular {...p} />
export const IconHeadphones = (p: IconProps): React.JSX.Element => <Headphones20Regular {...p} />
/** free audiobooks (public-domain recordings) */
/** a rating in the Microsoft Store */
export const IconHeart = (p: IconProps): React.JSX.Element => <Heart20Regular {...p} />
export const IconGear = (p: IconProps): React.JSX.Element => <Settings20Regular {...p} />
export const IconBookOpen = (p: IconProps): React.JSX.Element => <BookOpen20Regular {...p} />
export const IconDownload = (p: IconProps): React.JSX.Element => <ArrowDownload20Regular {...p} />
export const IconGrid = (p: IconProps): React.JSX.Element => <Grid20Regular {...p} />
export const IconSort = (p: IconProps): React.JSX.Element => <ArrowSort20Regular {...p} />

/* settings */
export const IconAppTheme = (p: IconProps): React.JSX.Element => <DarkTheme20Regular {...p} />
export const IconLanguage = (p: IconProps): React.JSX.Element => <LocalLanguage20Regular {...p} />
export const IconHyphenation = (p: IconProps): React.JSX.Element => <TextWrap20Regular {...p} />
export const IconKeepAwake = (p: IconProps): React.JSX.Element => <DesktopPulse20Regular {...p} />
export const IconGoal = (p: IconProps): React.JSX.Element => <Target20Regular {...p} />
export const IconSync = (p: IconProps): React.JSX.Element => <CloudSync20Regular {...p} />
export const IconInfo = (p: IconProps): React.JSX.Element => <Info20Regular {...p} />
export const IconDefaultApp = (p: IconProps): React.JSX.Element => <DocumentCheckmark20Regular {...p} />
export const IconLicense = (p: IconProps): React.JSX.Element => <Certificate20Regular {...p} />
export const IconNotices = (p: IconProps): React.JSX.Element => <DocumentBulletList20Regular {...p} />
export const IconSourceCode = (p: IconProps): React.JSX.Element => <Code20Regular {...p} />
export const IconUpdate = (p: IconProps): React.JSX.Element => <ArrowSync20Regular {...p} />
export const IconFeedback = (p: IconProps): React.JSX.Element => <PersonFeedback20Regular {...p} />
/** the informational InfoBar's icon */
export const IconInfoFilled = (p: IconProps): React.JSX.Element => <Info20Filled {...p} />

export const IconDictionary = (p: IconProps): React.JSX.Element => <BookLetter20Regular {...p} />
export const IconSearch = (p: IconProps): React.JSX.Element => <Search20Regular {...p} />
export const IconX = (p: IconProps): React.JSX.Element => <Dismiss20Regular {...p} />
export const IconCheck = (p: IconProps): React.JSX.Element => <Checkmark20Regular {...p} />
export const IconEllipsis = (p: IconProps): React.JSX.Element => <MoreHorizontal20Regular {...p} />
export const IconChevronLeft = (p: IconProps): React.JSX.Element => <ChevronLeft20Regular {...p} />
export const IconChevronRight = (p: IconProps): React.JSX.Element => <ChevronRight20Regular {...p} />
export const IconChevronDown = (p: IconProps): React.JSX.Element => <ChevronDown20Regular {...p} />

/* reader */
export const IconToc = (p: IconProps): React.JSX.Element => <List20Regular {...p} />
export const IconHighlightsPanel = (p: IconProps): React.JSX.Element => <Notebook20Regular {...p} />
export const IconUnderline = (p: IconProps): React.JSX.Element => <TextUnderline20Regular {...p} />
export const IconQuoteCard = (p: IconProps): React.JSX.Element => <TextQuote20Regular {...p} />
export const IconNotes = (p: IconProps): React.JSX.Element => <NoteEdit20Regular {...p} />
export const IconNote = (p: IconProps): React.JSX.Element => <Note20Regular {...p} />
export const IconPerson = (p: IconProps): React.JSX.Element => <Person20Regular {...p} />
export const IconTextSizeAA = (p: IconProps): React.JSX.Element => <TextFont20Regular {...p} />
export const IconShare = (p: IconProps): React.JSX.Element => <Share20Regular {...p} />
export const IconCopy = (p: IconProps): React.JSX.Element => <Copy20Regular {...p} />
export const IconMail = (p: IconProps): React.JSX.Element => <Mail20Regular {...p} />
export const IconFolderOpen = (p: IconProps): React.JSX.Element => <FolderOpen20Regular {...p} />
export const IconFullScreen = (p: IconProps): React.JSX.Element => <FullScreenMaximize20Regular {...p} />
export const IconGlobe = (p: IconProps): React.JSX.Element => <Globe20Regular {...p} />
export const IconTrash = (p: IconProps): React.JSX.Element => <Delete20Regular {...p} />
export const IconGoBack = (p: IconProps): React.JSX.Element => <ArrowLeft20Regular {...p} />
export const IconReturn = (p: IconProps): React.JSX.Element => <ArrowRight20Regular {...p} />
/** page background: light / dark / automatic */
export const IconPageBackground = (p: IconProps): React.JSX.Element => <DarkTheme20Regular {...p} />
export const IconCustomize = (p: IconProps): React.JSX.Element => <Options20Regular {...p} />
/** back to the page before a jump / return to it */
export const IconJumpBack = (p: IconProps): React.JSX.Element => <ArrowUndo20Regular {...p} />
export const IconJumpForward = (p: IconProps): React.JSX.Element => <ArrowRedo20Regular {...p} />
export const IconBookmark = ({ filled, ...p }: IconProps & { filled?: boolean }): React.JSX.Element =>
  filled ? <Bookmark20Filled {...p} /> : <Bookmark20Regular {...p} />

/* audiobook player */
export const IconPlay = (p: IconProps): React.JSX.Element => <Play20Filled {...p} />
export const IconPause = (p: IconProps): React.JSX.Element => <Pause20Filled {...p} />
export const IconSkipBack = (p: IconProps): React.JSX.Element => <SkipBack1520Regular {...p} />
export const IconSkipForward = (p: IconProps): React.JSX.Element => <SkipForward1520Regular {...p} />
export const IconPrevious = (p: IconProps): React.JSX.Element => <Previous20Regular {...p} />
export const IconNext = (p: IconProps): React.JSX.Element => <Next20Regular {...p} />
export const IconList = (p: IconProps): React.JSX.Element => <TextBulletListLtr20Regular {...p} />
export const IconMoon = (p: IconProps): React.JSX.Element => <WeatherMoon20Regular {...p} />
export const IconVolume = (p: IconProps): React.JSX.Element => <Speaker220Regular {...p} />
export const IconSpeed = (p: IconProps): React.JSX.Element => <TopSpeed20Regular {...p} />

/* your data is safe and yours */
export const IconErrorFilled = (p: IconProps): React.JSX.Element => <ErrorCircle20Filled {...p} />
export const IconWarningFilled = (p: IconProps): React.JSX.Element => <Warning20Filled {...p} />
export const IconSuccessFilled = (p: IconProps): React.JSX.Element => <CheckmarkCircle20Filled {...p} />
export const IconExport = (p: IconProps): React.JSX.Element => <ArrowExportLtr20Regular {...p} />
export const IconBackup = (p: IconProps): React.JSX.Element => <Archive20Regular {...p} />
export const IconRestore = (p: IconProps): React.JSX.Element => <ArchiveArrowBack20Regular {...p} />

/* read aloud */
export const IconVoice = (p: IconProps): React.JSX.Element => <PersonVoice20Regular {...p} />
export const IconStop = (p: IconProps): React.JSX.Element => <Stop20Filled {...p} />
