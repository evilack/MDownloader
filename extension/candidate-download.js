import {ErrorText, Translate, LocalizedError} from './lib/i18n.js';
import {CreateButton, SendRequest} from './lib/ui.js';
import {IsStreamFormat} from './lib/media.js';
import {CreateDownloadOptionsDialog} from './download-options-dialog.js';
import {CandidateJobControl,UpdateCandidateDownloadButton} from './lib/candidate-download-state.js';

export function CreateCandidateDownloadActions(Announce, OnActionFinished, AwaitScan = async () => {}, MakeOptions = CreateDownloadOptionsDialog)
{
	let Options;
	let ActiveActions = 0;
	function CreateDownloadButton(Candidate, Input, IsCurrent, MountOptions, FindReplacement)
	{
		const Button = CreateButton('', async UiEvent =>
		{
			if (Button.disabled) return;
			const Control=CandidateJobControl(Button);
			if(Control)
			{
				ActiveActions++;
				UpdateCandidateDownloadButton(Button,{controlRequestId:Control.requestId});
				try {await SendRequest('control',Control);}
				catch(ErrorValue) {UpdateCandidateDownloadButton(Button,{controlRequestId:undefined});Announce(ErrorText(ErrorValue));}
				finally {ActiveActions--;OnActionFinished();}
				return;
			}
			if (ActiveActions) return;
			const WithOptions=UiEvent.shiftKey===true;
			let Placement;
			let Target = {candidate: Candidate, input: Input, isCurrent: IsCurrent, mountOptions: MountOptions, button: Button};
			ActiveActions++;
			UpdateCandidateDownloadButton(Button,{pending:true});
			try
			{
				if (Candidate.sitePermission && !await chrome.permissions.contains({origins: [Candidate.sitePermission]}))
				{
					Announce(Translate('view_site_access_needed', Candidate.sitePermission.slice(0, -2)));
					return;
				}
				const Origins=Candidate.format==='YOUTUBE' ? ['https://www.youtube.com/*','https://youtubei.googleapis.com/*',...(!WithOptions?['https://*.googlevideo.com/*']:[])] : Candidate.serverPermission ? [Candidate.serverPermission] : [];
				if (Origins.length && !await chrome.permissions.request({origins:Origins}))
				{
					Announce(Translate('view_permission_denied')); return;
				}
				await AwaitScan();
				if (!IsCurrent())
				{
					const Replacement = FindReplacement?.();
					if (!Replacement || Replacement.button.disabled || CandidateJobControl(Replacement.button)) return;
					Target = Replacement;
					UpdateCandidateDownloadButton(Target.button, {pending: true});
				}
				const {candidate: Media, input: Request} = Target;
				let Selection={};
				if(WithOptions) {
					Options ||= MakeOptions();
					Placement=Target.mountOptions();
					Selection=await (Placement?.container ? Options.openInline(Media,Request,Placement.container) : Options.open(Media,Request));
				} else if(Media.format==='YOUTUBE') {
					const Qualities=await SendRequest('youtubeQualities',Request);
					if(!Qualities?.length) throw new LocalizedError('youtube_format_unavailable');
					Selection={quality:Qualities[0]};
				}
				if (!Selection || !Target.isCurrent()) return;
				UpdateCandidateDownloadButton(Target.button,{queued:true}); Announce(Translate('view_download_queueing'));
				const Chosen=Selection.quality;
				const Quality=Media.format==='YOUTUBE' ? Chosen?.quality : Media.format==='WEBRTC' && Chosen ? {name:Chosen.name,session:Chosen.session} : undefined;
				const Job=await SendRequest('enqueue',{...Request,requestId:crypto.randomUUID(),...(Media.format==='M3U8' && Selection.liveStart?{liveStart:Selection.liveStart}:{}),...(Selection.captionOverride?{captionOverride:Selection.captionOverride}:{}),...(Selection.captionSettings?{captionSettings:Selection.captionSettings}:{}),...(Media.format==='M3U8' && Chosen?.url?{variantUrl:Chosen.url}:{}),...(Quality?{quality:Quality}:{}),...(Selection.subtitleOptions?{subtitleOptions:Selection.subtitleOptions}:{})});
				if (['complete','failed','canceled','interrupted','unknown'].includes(Job.state)) UpdateCandidateDownloadButton(Target.button,{queued:false});
				if (!Target.isCurrent()) return;
				if (Job.state==='started') Announce(IsStreamFormat(Media.format)?'':Translate('view_download_started'));
				else Announce(Translate('view_download_check_manager'));
			}
			catch(ErrorValue) {UpdateCandidateDownloadButton(Target.button,{queued:false});if(Target.isCurrent()) Announce(ErrorText(ErrorValue),true);}
			finally {
				Placement?.dispose();
				UpdateCandidateDownloadButton(Target.button, {pending: false});
				if (Target.button !== Button) UpdateCandidateDownloadButton(Button, {pending: false});
				ActiveActions--;
				OnActionFinished();
			}
		},true);
		return UpdateCandidateDownloadButton(Button,{permission:!!(Candidate.serverPermission || Candidate.sitePermission)});
	}
	return {CreateDownloadButton,IsBusy:()=>ActiveActions>0,CloseQuality:()=>Options?.close()};
}
