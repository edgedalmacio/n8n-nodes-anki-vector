// The subset of the Vector SDK protocol this package uses. Embedded so no file is read at runtime.
export const protocol = `
syntax="proto3";
package Anki.Vector.external_interface;
service ExternalInterface {
 rpc VersionState(Empty) returns (Version);
 rpc BatteryState(Empty) returns (Battery);
 rpc ListAnimationTriggers(Empty) returns (Names);
 rpc EventStream(Filter) returns (stream Envelope);
 rpc BehaviorControl(stream Request) returns (stream Grant);
 rpc SayText(Speech) returns (Spoken);
 rpc PlayAnimationTrigger(Trigger) returns (Played);
 rpc PlayAnimation(Clip) returns (Played);
 rpc SetEyeColor(Color) returns (Reply);
}
message Empty {}
message Status { int32 code=1; }
message Reply { Status status=1; }
message Version { Status status=1; string os=2; string engine=3; }
message Battery { Status status=1; int32 level=2; float volts=3; bool charging=4; bool docked=5; }
message Name {string name=1;}
message Names {Status status=1; repeated Name triggers=2;}
message Filter { Items whiteList=1; string connectionId=3; }
message Items { repeated string list=1; }
message Envelope {Event event=2;}
message Event {Empty face=5; ObjectEvent object=7; State robot=10;}
message ObjectEvent {Empty tap=6;}
message State {uint32 status=15; Touch touch=17;}
message Touch {bool down=2;}
message Request {Empty release=1; Priority request=2;}
message Priority {int32 priority=1;}
message Grant {Empty granted=1; Empty lost=2;}
message Speech {string text=1; bool voice=2; float duration=3;}
message Spoken {Status status=1; int32 state=2;}
message Trigger {Name trigger=1; uint32 loops=2; bool liftSafe=3; bool ignoreBody=4; bool ignoreLift=6;}
message Clip {Name animation=1; uint32 loops=2; bool ignoreBody=3; bool ignoreLift=5;}
message Played {Status status=1; int32 result=2; Name animation=3;}
message Color {float hue=1; float saturation=2;}
`;
